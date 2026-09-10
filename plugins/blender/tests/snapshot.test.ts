import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BridgeProfileError, type BridgeProfileV1 } from '../scripts/lib/profile.ts';
import type { McpInitializeResultV1, McpSessionV1 } from '../scripts/lib/session.ts';
import {
  SCENE_SNAPSHOT_FILENAME,
  SnapshotError,
  canonicalizeSnapshotSource,
  captureSceneSnapshot,
  createSceneSnapshot,
  fingerprintSnapshotSource,
  type SceneSnapshotSourceV1,
} from '../scripts/lib/snapshot.ts';
import { runSnapshotCommand } from '../scripts/snapshot.ts';

const profile: BridgeProfileV1 = Object.freeze({
  schemaVersion: 1,
  command: 'bridge.exe',
  args: [],
  env: {},
  startupTimeoutMs: 1_000,
  toolTimeoutMs: 1_000,
});

const response = (payload: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
});

const summaryObject = (
  name: string,
  type: string,
  visible: boolean,
  changes: Partial<Record<'parent' | 'hide_viewport', string | boolean | null>> = {},
) => ({
  name,
  type,
  parent: changes.parent === undefined ? null : changes.parent,
  data_name: `${name}Data`,
  selected: name === 'Alpha',
  visible,
  hide_viewport: changes.hide_viewport === undefined ? false : changes.hide_viewport,
});

const summaryPayload = (changes: Record<string, unknown> = {}) => ({
  status: 'ok',
  result: {
    status: 'ok',
    scene_name: 'Scene',
    active_workspace: 'Layout',
    active_object: 'Alpha',
    object_mode: 'OBJECT',
    camera_object: null,
    collections: [
      {
        name: 'Zeta',
        exclude: false,
        hide_viewport: false,
        objects: [summaryObject('Key', 'LIGHT', true)],
        children: [{
          name: 'Alpha Collection',
          exclude: false,
          hide_viewport: false,
          objects: [summaryObject('Hidden', 'MESH', false), summaryObject('Alpha', 'MESH', true)],
          children: [],
        }],
      },
      { name: 'Beta', exclude: false, hide_viewport: false, objects: [], children: [] },
    ],
    ...changes,
  },
});

const detailPayload = (changes: Record<string, unknown> = {}) => ({
  status: 'ok',
  result: {
    status: 'ok',
    name: 'Alpha',
    type: 'MESH',
    location: [1, 2, 3],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    dimensions: [4, 5, 6],
    parent: null,
    children: [],
    modifiers: [],
    constraints: [],
    materials: [],
    visibility: { hide_viewport: false, hide_render: true, hide_get: false },
    data_name: 'AlphaData',
    collections: ['Zeta/Alpha Collection'],
    message: null,
    ...changes,
  },
});

class FakeSession implements McpSessionV1 {
  readonly calls: Array<{ name: string; args?: Record<string, unknown> }> = [];
  closed = false;
  private readonly summary: unknown;
  private readonly detail: unknown;
  private readonly tools: readonly { name: string }[];

  constructor(
    summary: unknown = summaryPayload(),
    detail: unknown = detailPayload(),
    tools: readonly { name: string }[] = [
      { name: 'get_objects_summary' }, { name: 'get_object_detail_summary' },
    ],
  ) {
    this.summary = summary;
    this.detail = detail;
    this.tools = tools;
  }

  async initialize(): Promise<McpInitializeResultV1> {
    this.calls.push({ name: 'initialize' });
    return { protocolVersion: '2025-03-26', serverInfo: { name: 'Blender Lab', version: '1.0.0' }, capabilities: {} };
  }

  async listTools(): Promise<readonly { name: string }[]> {
    this.calls.push({ name: 'listTools' });
    return this.tools;
  }

  async callTool(name: string, args?: Record<string, unknown>) {
    this.calls.push({ name, args });
    return response(name === 'get_objects_summary' ? this.summary : this.detail);
  }

  async close(): Promise<void> { this.closed = true; }
}

const source = (reverse = false): SceneSnapshotSourceV1 => ({
  schemaVersion: 1,
  server: { protocolVersion: '2025-03-26', name: 'Blender Lab', version: '1.0.0' },
  scene: {
    name: 'Scene', workspace: 'Layout', activeObject: 'Alpha', mode: 'OBJECT',
    collections: reverse
      ? [{ path: 'B', excluded: false, hideViewport: false, objectNames: ['Beta', 'Alpha'] }, { path: 'A', excluded: false, hideViewport: false, objectNames: [] }]
      : [{ path: 'A', excluded: false, hideViewport: false, objectNames: [] }, { path: 'B', excluded: false, hideViewport: false, objectNames: ['Alpha', 'Beta'] }],
    objects: reverse
      ? [{ name: 'Beta', type: 'LIGHT', collectionPaths: ['B'], visibility: { visible: true, hideViewport: false } }, { name: 'Alpha', type: 'MESH', collectionPaths: ['B'], visibility: { visible: true, hideViewport: false }, transform: { location: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] }, dimensions: [4, 5, 6] }]
      : [{ name: 'Alpha', type: 'MESH', collectionPaths: ['B'], visibility: { visible: true, hideViewport: false }, transform: { location: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] }, dimensions: [4, 5, 6] }, { name: 'Beta', type: 'LIGHT', collectionPaths: ['B'], visibility: { visible: true, hideViewport: false } }],
  },
});

const snapshotError = (code: string) => (error: unknown) => error instanceof SnapshotError
  && error.code === code
  && !error.message.includes('private')
  && !error.message.includes('{');

test('canonicalizes equivalent sources and fingerprints only the source', () => {
  const first = source();
  const second = source(true);
  assert.equal(canonicalizeSnapshotSource(first), canonicalizeSnapshotSource(second));
  const fingerprint = fingerprintSnapshotSource(first);
  assert.match(fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(fingerprint, fingerprintSnapshotSource(second));
  const initial = createSceneSnapshot(first, new Date('2026-09-08T01:02:03.000Z'));
  const later = createSceneSnapshot(second, new Date('2026-09-08T01:02:04.000Z'));
  assert.notEqual(initial.capturedAt, later.capturedAt);
  assert.equal(initial.sourceFingerprint, later.sourceFingerprint);
  assert.deepEqual(initial.scene.objects.map((item) => item.name), ['Alpha', 'Beta']);
  assert.throws(
    () => createSceneSnapshot({ ...first, scene: { ...first.scene, objects: [{ ...first.scene.objects[0], dimensions: [Number.NaN, 5, 6] }] } }, new Date()),
    snapshotError('snapshot_output_invalid'),
  );
});

test('captures only visible meshes in sorted request order and freezes artifact values', async () => {
  const session = new FakeSession();
  const snapshot = await captureSceneSnapshot(session, new Date('2026-09-08T01:02:03.000Z'));
  assert.deepEqual(session.calls, [
    { name: 'initialize' }, { name: 'listTools' }, { name: 'get_objects_summary', args: {} },
    { name: 'get_object_detail_summary', args: { name: 'Alpha' } },
  ]);
  assert.deepEqual(snapshot.scene.collections.map((item) => item.path), ['Beta', 'Zeta', 'Zeta/Alpha Collection']);
  assert.deepEqual(snapshot.scene.objects.map((item) => item.name), ['Alpha', 'Hidden', 'Key']);
  assert.deepEqual(snapshot.scene.objects[0].transform, { location: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] });
  assert.deepEqual(snapshot.scene.objects[0].dimensions, [4, 5, 6]);
  assert.deepEqual(snapshot.scene.objects[0].visibility, { visible: true, hideViewport: false, hideRender: true, hideGet: false });
  assert.equal('units' in snapshot, false);
  assert.equal('meshCount' in snapshot.scene.objects[0], false);
  assert.equal('worldBounds' in snapshot.scene.objects[0], false);
  assert.ok(Object.isFrozen(snapshot));
  assert.ok(Object.isFrozen(snapshot.scene.objects));
});

test('rejects malformed summaries and details without raw remote content', async () => {
  const malformedSummary = new FakeSession({ status: 'ok', result: { status: 'ok', private: 'private summary' } });
  await assert.rejects(captureSceneSnapshot(malformedSummary, new Date()), snapshotError('snapshot_summary_invalid'));

  const duplicate = summaryPayload({ collections: [{ name: 'A', exclude: false, hide_viewport: false, objects: [summaryObject('Alpha', 'MESH', true)], children: [] }, { name: 'B', exclude: false, hide_viewport: false, objects: [summaryObject('Alpha', 'MESH', true)], children: [] }] });
  await assert.rejects(captureSceneSnapshot(new FakeSession(duplicate), new Date()), snapshotError('snapshot_summary_invalid'));

  const badDetail = new FakeSession(summaryPayload(), detailPayload({ name: 'private detail' }));
  await assert.rejects(captureSceneSnapshot(badDetail, new Date()), snapshotError('snapshot_detail_invalid'));

  const nonFinite = new FakeSession(summaryPayload(), detailPayload({ location: [1, Number.POSITIVE_INFINITY, 3] }));
  await assert.rejects(captureSceneSnapshot(nonFinite, new Date()), snapshotError('snapshot_detail_invalid'));
});

test('does not read the scene when a required tool is absent', async () => {
  const session = new FakeSession(summaryPayload(), detailPayload(), [{ name: 'get_objects_summary' }]);
  await assert.rejects(captureSceneSnapshot(session, new Date()), (error: unknown) => (error as { code?: string }).code === 'required_tool_missing');
  assert.deepEqual(session.calls.map((call) => call.name), ['initialize', 'listTools']);
});

test('writes the narrow artifact and redacts command failures', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'blender-snapshot-'));
  const output = join(parent, 'artifact');
  const stdout: string[] = [];
  const stderr: string[] = [];
  const session = new FakeSession();
  const dependencies = {
    loadProfile: () => profile,
    openSession: async () => session,
    now: () => new Date('2026-09-08T01:02:03.000Z'),
    writeStdout: (line: string) => { stdout.push(line); },
    writeStderr: (line: string) => { stderr.push(line); },
  };
  assert.equal(await runSnapshotCommand(['--profile', 'private-profile', '--output', output], dependencies), 0);
  assert.equal(stderr.length, 0);
  assert.equal(stdout.length, 1);
  assert.ok(stdout[0].endsWith('\n'));
  const result = JSON.parse(stdout[0]) as { artifactPath: string; sourceFingerprint: string };
  assert.equal(result.artifactPath, join(output, SCENE_SNAPSHOT_FILENAME));
  assert.equal(result.sourceFingerprint, JSON.parse(String(await import('node:fs').then((fs) => fs.readFileSync(result.artifactPath, 'utf8')))).sourceFingerprint);
  assert.deepEqual(readdirSync(output), [SCENE_SNAPSHOT_FILENAME]);
  assert.ok(session.closed);

  for (const argv of [[], ['--profile', 'a'], ['--profile', 'a', '--profile', 'b', '--output', output], ['--unknown', 'a', '--output', output]]) {
    const out: string[] = []; const err: string[] = [];
    assert.equal(await runSnapshotCommand(argv, { ...dependencies, writeStdout: (line) => { out.push(line); }, writeStderr: (line) => { err.push(line); } }), 1);
    assert.deepEqual(out, []); assert.deepEqual(err, ['snapshot failed: snapshot_write_failed\n']);
  }

  const outputFile = join(parent, 'file');
  writeFileSync(outputFile, 'existing');
  const fileErrors: string[] = [];
  assert.equal(await runSnapshotCommand(['--profile', 'a', '--output', outputFile], { ...dependencies, writeStderr: (line) => { fileErrors.push(line); } }), 1);
  assert.deepEqual(fileErrors, ['snapshot failed: snapshot_output_invalid\n']);
  assert.ok(existsSync(outputFile));

  const failedOutput = join(parent, 'absent');
  const captureErrors: string[] = [];
  const failingSession = new FakeSession({ private: 'bad payload' });
  assert.equal(await runSnapshotCommand(['--profile', 'a', '--output', failedOutput], { ...dependencies, openSession: async () => failingSession, writeStderr: (line) => { captureErrors.push(line); } }), 1);
  assert.deepEqual(captureErrors, ['snapshot failed: snapshot_summary_invalid\n']);
  assert.equal(existsSync(failedOutput), false);
  assert.ok(failingSession.closed);

  const profileErrors: string[] = [];
  assert.equal(await runSnapshotCommand(['--profile', 'private-profile', '--output', join(parent, 'unused')], { ...dependencies, loadProfile: () => { throw new BridgeProfileError('profile_read_failed', 'private profile'); }, writeStderr: (line) => { profileErrors.push(line); } }), 1);
  assert.deepEqual(profileErrors, ['snapshot failed: profile_read_failed\n']);
});
