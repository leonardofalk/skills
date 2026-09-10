import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parse } from 'yaml';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const PLUGIN_ROOT = join(ROOT, 'plugins/blender');
const OWNED_PATHS = [
  'plugins/blender/.codex-plugin/plugin.json',
  'plugins/blender/plugin.yaml',
  'plugins/blender/skills/setup/SKILL.md',
  'plugins/blender/skills/setup/references/windows-wsl.md',
  'plugins/blender/skills/scene/SKILL.md',
  'plugins/blender/README.md',
  'plugins/blender/tests/cli-integration.test.ts',
] as const;

const FAKE_SECRET = 'integration-fake-secret';

function readSkill(path: string, name: string): string {
  const source = readFileSync(path, 'utf8');
  const match = /^---\n([\s\S]*?)\n---\n/u.exec(source);
  assert.ok(match, `missing frontmatter in ${path}`);
  const frontmatter = parse(match[1]) as Record<string, unknown>;
  for (const key of ['name', 'description', 'model', 'effort', 'allowed-tools']) {
    assert.equal(typeof frontmatter[key], 'string', `missing ${key} in ${path}`);
    assert.notEqual((frontmatter[key] as string).trim(), '', `empty ${key} in ${path}`);
  }
  assert.ok(frontmatter.metadata && typeof frontmatter.metadata === 'object' && !Array.isArray(frontmatter.metadata));
  assert.equal(frontmatter.name, name);
  return source;
}

function assertSafeSkill(source: string, path: string): void {
  for (const pattern of [
    /execute_blender_code/iu,
    /\bbpy\b/iu,
    /tools\/call/iu,
    /callTool\(/u,
    /\|/u,
    /\beval\b/iu,
    /\bpython\b/iu,
    /npm install/iu,
    /[A-Za-z]:[\\/]/u,
  ]) {
    assert.doesNotMatch(source, pattern, `unsafe content in ${path}`);
  }
}

function runNode(args: readonly string[]): Promise<{
  code: number | null;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--experimental-strip-types', ...args], {
      cwd: ROOT,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function parseOneJsonLine(stdout: string): Record<string, unknown> {
  assert.ok(stdout.endsWith('\n'));
  assert.equal(stdout.trim().split('\n').length, 1);
  return JSON.parse(stdout) as Record<string, unknown>;
}

function assertRedacted(output: string, path: string): void {
  assert.equal(output.includes(FAKE_SECRET), false);
  assert.equal(output.includes(path), false);
  assert.doesNotMatch(output, /child stderr/iu);
  assert.doesNotMatch(output, /(?:^|\n)(?:Error:|\s+at\s)/u);
}

test('registers both Blender skills with safe, complete metadata', () => {
  for (const path of OWNED_PATHS) {
    assert.ok(existsSync(join(ROOT, path)), `missing ${path}`);
  }

  const codex = JSON.parse(readFileSync(join(PLUGIN_ROOT, '.codex-plugin/plugin.json'), 'utf8')) as Record<string, unknown>;
  const hermes = parse(readFileSync(join(PLUGIN_ROOT, 'plugin.yaml'), 'utf8')) as Record<string, unknown>;
  assert.equal(codex.skills, './skills/');
  assert.deepEqual(hermes.skills, ['./skills/setup', './skills/scene']);

  const setupPath = join(PLUGIN_ROOT, 'skills/setup/SKILL.md');
  const scenePath = join(PLUGIN_ROOT, 'skills/scene/SKILL.md');
  const setup = readSkill(setupPath, 'setup');
  const scene = readSkill(scenePath, 'scene');
  const reference = readFileSync(join(PLUGIN_ROOT, 'skills/setup/references/windows-wsl.md'), 'utf8');
  assert.match(reference, /Windows/u);
  assert.match(reference, /WSL/u);
  assert.match(reference, /stdio/u);

  assertSafeSkill(setup, setupPath);
  assertSafeSkill(scene, scenePath);
  assert.match(setup, /scripts\/doctor\.ts/u);
  assert.match(scene, /scripts\/doctor\.ts/u);
  assert.match(scene, /scripts\/snapshot\.ts/u);
  assert.match(setup, /explicit user-supplied\s+profile path/iu);
  assert.match(scene, /explicit user-supplied\s+profile path/iu);
  assert.match(setup, /explicit authorization[\s\S]*?(?:profile|configuration)/iu);
  assert.ok(scene.indexOf('doctor.ts') < scene.indexOf('snapshot.ts'));
  assert.match(scene, /explicit output directory/iu);
  assert.match(scene, /read-only for Blender/iu);
});

test('runs doctor and snapshot through only the required fake MCP protocol sequence', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'blender-cli-integration-'));
  const bridgePath = join(directory, 'fake-bridge.mjs');
  const profilePath = join(directory, 'profile.json');
  const invalidProfilePath = join(directory, 'invalid-profile.json');
  const outputDirectory = join(directory, 'snapshot');

  try {
    writeFileSync(bridgePath, `
import readline from 'node:readline';

const summary = {
  status: 'ok',
  result: {
    status: 'ok',
    scene_name: 'Integration Scene',
    active_workspace: 'Layout',
    active_object: 'ExampleMesh',
    object_mode: 'OBJECT',
    camera_object: null,
    collections: [{
      name: 'Collection',
      exclude: false,
      hide_viewport: false,
      objects: [{
        name: 'ExampleMesh',
        type: 'MESH',
        parent: null,
        data_name: 'ExampleMeshData',
        selected: true,
        visible: true,
        hide_viewport: false,
      }],
      children: [],
    }],
  },
};
const detail = {
  status: 'ok',
  result: {
    status: 'ok',
    name: 'ExampleMesh',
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
    visibility: { hide_viewport: false, hide_render: false, hide_get: false },
    data_name: 'ExampleMeshData',
    collections: ['Collection'],
    message: null,
  },
};
let stage = 0;
function fail() {
  process.stderr.write('unplanned request\\n');
  process.exit(1);
}
function respond(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
}
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let request;
  try { request = JSON.parse(line); } catch { fail(); return; }
  if (!Object.hasOwn(request, 'id')) {
    if (stage === 1 && request.method === 'notifications/initialized' && request.params === undefined) {
      stage = 2;
      return;
    }
    fail();
    return;
  }
  if (stage === 0 && request.method === 'initialize' && request.params?.protocolVersion === '2024-11-05') {
    stage = 1;
    respond(request.id, { protocolVersion: '2024-11-05', serverInfo: { name: 'Integration Fake', version: '1.0.0' }, capabilities: {} });
    return;
  }
  if (stage === 2 && request.method === 'tools/list' && request.params === undefined) {
    stage = 3;
    respond(request.id, { tools: [{ name: 'get_objects_summary' }, { name: 'get_object_detail_summary' }] });
    return;
  }
  if (stage === 3 && request.method === 'tools/call' && request.params?.name === 'get_objects_summary' && JSON.stringify(request.params.arguments) === '{}') {
    stage = 4;
    respond(request.id, { content: [{ type: 'text', text: JSON.stringify(summary) }], structuredContent: summary });
    return;
  }
  if (stage === 4 && request.method === 'tools/call' && request.params?.name === 'get_object_detail_summary' && JSON.stringify(request.params.arguments) === JSON.stringify({ name: 'ExampleMesh' })) {
    stage = 5;
    respond(request.id, { content: [{ type: 'text', text: JSON.stringify(detail) }], structuredContent: detail });
    return;
  }
  fail();
});
`, 'utf8');
    writeFileSync(profilePath, JSON.stringify({
      schemaVersion: 1,
      command: process.execPath,
      args: [bridgePath],
      env: {},
      startupTimeoutMs: 1_000,
      toolTimeoutMs: 1_000,
    }), 'utf8');
    writeFileSync(invalidProfilePath, JSON.stringify({ secret: FAKE_SECRET }), 'utf8');

    const doctor = await runNode([
      'plugins/blender/scripts/doctor.ts',
      '--profile',
      profilePath,
    ]);
    assert.equal(doctor.code, 0);
    assert.deepEqual(parseOneJsonLine(doctor.stdout), {
      schemaVersion: 1,
      status: 'ok',
      code: 'ok',
      server: { name: 'Integration Fake', version: '1.0.0' },
      sceneRead: true,
    });

    const snapshot = await runNode([
      'plugins/blender/scripts/snapshot.ts',
      '--profile',
      profilePath,
      '--output',
      outputDirectory,
    ]);
    assert.equal(snapshot.code, 0);
    const result = parseOneJsonLine(snapshot.stdout);
    const artifactPath = join(outputDirectory, 'scene-snapshot.v1.json');
    assert.equal(result.schemaVersion, 1);
    assert.equal(result.artifactPath, artifactPath);
    assert.match(result.sourceFingerprint as string, /^[a-f0-9]{64}$/u);
    const artifact = JSON.parse(readFileSync(artifactPath, 'utf8')) as Record<string, unknown>;
    assert.equal(artifact.schemaVersion, 1);
    assert.equal(artifact.sourceFingerprint, result.sourceFingerprint);

    const invalidDoctor = await runNode([
      'plugins/blender/scripts/doctor.ts',
      '--profile',
      invalidProfilePath,
    ]);
    assert.notEqual(invalidDoctor.code, 0);
    assert.notEqual(invalidDoctor.stdout, JSON.stringify({ schemaVersion: 1, status: 'ok', code: 'ok' }) + '\n');
    assertRedacted(`${invalidDoctor.stdout}${invalidDoctor.stderr}`, invalidProfilePath);

    const invalidSnapshot = await runNode([
      'plugins/blender/scripts/snapshot.ts',
      '--profile',
      profilePath,
    ]);
    assert.notEqual(invalidSnapshot.code, 0);
    assert.equal(invalidSnapshot.stdout, '');
    assertRedacted(`${invalidSnapshot.stdout}${invalidSnapshot.stderr}`, profilePath);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
