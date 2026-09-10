import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { McpSessionV1 } from './session.ts';
import {
  SNAPSHOT_REQUIRED_TOOLS,
  parseToolCallResult,
  readToolPayload,
  requireTools,
} from './tool-contracts.ts';

export const SCENE_SNAPSHOT_FILENAME = 'scene-snapshot.v1.json';
export const SCENE_SNAPSHOT_SCHEMA_VERSION = 1;

export interface SnapshotServerIdentityV1 { protocolVersion: string; name: string; version?: string; }
export interface SnapshotTransformV1 {
  location: readonly [number, number, number];
  rotation: readonly [number, number, number];
  scale: readonly [number, number, number];
}
export interface SnapshotObjectVisibilityV1 { visible: boolean; hideViewport: boolean; hideRender?: boolean; hideGet?: boolean; }
export interface SnapshotCollectionV1 { path: string; parentPath?: string; excluded: boolean; hideViewport: boolean; objectNames: readonly string[]; }
export interface SnapshotObjectV1 {
  name: string;
  type: string;
  parentName?: string;
  collectionPaths: readonly string[];
  visibility: SnapshotObjectVisibilityV1;
  transform?: SnapshotTransformV1;
  dimensions?: readonly [number, number, number];
}
export interface SceneSnapshotSourceV1 {
  schemaVersion: typeof SCENE_SNAPSHOT_SCHEMA_VERSION;
  server: SnapshotServerIdentityV1;
  scene: {
    name: string;
    workspace: string;
    activeObject?: string;
    mode: string;
    collections: readonly SnapshotCollectionV1[];
    objects: readonly SnapshotObjectV1[];
  };
}
export interface SceneSnapshotV1 extends SceneSnapshotSourceV1 { capturedAt: string; sourceFingerprint: string; }
export type SnapshotErrorCode = 'snapshot_summary_invalid' | 'snapshot_detail_invalid' | 'snapshot_output_invalid' | 'snapshot_write_failed';
export class SnapshotError extends Error {
  readonly code: SnapshotErrorCode;
  constructor(code: SnapshotErrorCode) { super(`scene snapshot failed: ${code}`); this.code = code; this.name = 'SnapshotError'; }
}

type SnapshotKind = 'snapshot_summary_invalid' | 'snapshot_detail_invalid' | 'snapshot_output_invalid';
type RecordValue = Record<string, unknown>;
interface SummaryResult {
  sceneName: string;
  workspace: string;
  activeObject?: string;
  mode: string;
  collections: SnapshotCollectionV1[];
  objects: SnapshotObjectV1[];
}

const fail = (code: SnapshotErrorCode): never => { throw new SnapshotError(code); };
const compare = (left: string, right: string): number => left < right ? -1 : left > right ? 1 : 0;
const own = (value: object, key: string): boolean => Object.hasOwn(value, key);
const record = (value: unknown): RecordValue | undefined => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  try { return Object.getPrototypeOf(value) === Object.prototype ? value as RecordValue : undefined; } catch { return undefined; }
};
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value);
const nullableText = (value: unknown): value is string | null => value === null || text(value);
const bool = (value: unknown): value is boolean => typeof value === 'boolean';
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const frozenArray = <T>(values: readonly T[]): readonly T[] => Object.freeze([...values]);
const sorted = (values: readonly string[]): readonly string[] => frozenArray([...values].sort(compare));
const vector = (value: unknown, code: SnapshotKind): readonly [number, number, number] => {
  if (!Array.isArray(value) || value.length !== 3 || value.some((item) => typeof item !== 'number' || Object.is(item, Number.NaN) || !Number.isFinite(item))) return fail(code);
  return Object.freeze([value[0], value[1], value[2]]) as unknown as readonly [number, number, number];
};
const frozenVisibility = (value: SnapshotObjectVisibilityV1): SnapshotObjectVisibilityV1 => Object.freeze({ ...value });
const frozenTransform = (value: SnapshotTransformV1): SnapshotTransformV1 => Object.freeze({
  location: vector(value.location, 'snapshot_output_invalid'),
  rotation: vector(value.rotation, 'snapshot_output_invalid'),
  scale: vector(value.scale, 'snapshot_output_invalid'),
});

function resultPayload(payload: unknown, code: SnapshotKind): RecordValue {
  const root = record(payload); const result = root === undefined ? undefined : record(root.result);
  if (root === undefined || root.status !== 'ok' || result === undefined || result.status !== 'ok') return fail(code);
  return result;
}

function adaptSummaryObject(value: unknown, path: string, code: SnapshotKind): SnapshotObjectV1 {
  const input = record(value);
  if (input === undefined || !text(input.name) || !text(input.type) || !nullableText(input.parent)
    || !nullableText(input.data_name) || !bool(input.selected) || !bool(input.visible) || !bool(input.hide_viewport)) return fail(code);
  return {
    name: input.name,
    type: input.type,
    ...(input.parent === null ? {} : { parentName: input.parent }),
    collectionPaths: frozenArray([path]),
    visibility: frozenVisibility({ visible: input.visible, hideViewport: input.hide_viewport }),
  };
}

function adaptSummary(payload: unknown): SummaryResult {
  const input = resultPayload(payload, 'snapshot_summary_invalid');
  if (!text(input.scene_name) || !text(input.active_workspace) || !nullableText(input.active_object) || !text(input.object_mode)
    || !nullableText(input.camera_object) || !Array.isArray(input.collections)) fail('snapshot_summary_invalid');
  const paths = new Set<string>(); const names = new Set<string>();
  const collections: SnapshotCollectionV1[] = []; const objects: SnapshotObjectV1[] = [];
  const walk = (nodes: unknown, parentPath?: string): void => {
    if (!Array.isArray(nodes)) fail('snapshot_summary_invalid');
    for (const node of nodes) {
      const collection = record(node);
      if (collection === undefined || !text(collection.name) || !bool(collection.exclude) || !bool(collection.hide_viewport)
        || !Array.isArray(collection.objects) || !Array.isArray(collection.children)) fail('snapshot_summary_invalid');
      const path = parentPath === undefined ? collection.name : `${parentPath}/${collection.name}`;
      if (paths.has(path)) fail('snapshot_summary_invalid');
      paths.add(path);
      const entries: SnapshotObjectV1[] = [];
      for (const candidate of collection.objects) {
        const object = adaptSummaryObject(candidate, path, 'snapshot_summary_invalid');
        if (names.has(object.name)) fail('snapshot_summary_invalid');
        names.add(object.name); entries.push(object); objects.push(object);
      }
      collections.push({ path, ...(parentPath === undefined ? {} : { parentPath }), excluded: collection.exclude, hideViewport: collection.hide_viewport, objectNames: sorted(entries.map((entry) => entry.name)) });
      walk(collection.children, path);
    }
  };
  walk(input.collections);
  const allNames = new Set(objects.map((object) => object.name));
  if (objects.some((object) => object.parentName !== undefined && !allNames.has(object.parentName))
    || (input.active_object !== null && !allNames.has(input.active_object))) fail('snapshot_summary_invalid');
  return {
    sceneName: input.scene_name,
    workspace: input.active_workspace,
    ...(input.active_object === null ? {} : { activeObject: input.active_object }),
    mode: input.object_mode,
    collections,
    objects,
  };
}

function adaptDetail(payload: unknown, summary: SnapshotObjectV1): Pick<SnapshotObjectV1, 'transform' | 'dimensions' | 'visibility'> {
  const input = resultPayload(payload, 'snapshot_detail_invalid');
  const visibility = record(input.visibility);
  if (!text(input.name) || !text(input.type) || !nullableText(input.parent) || !strings(input.children)
    || !Array.isArray(input.modifiers) || !Array.isArray(input.constraints) || !Array.isArray(input.materials)
    || visibility === undefined || !bool(visibility.hide_viewport) || !bool(visibility.hide_render) || !bool(visibility.hide_get)
    || !nullableText(input.data_name) || !strings(input.collections) || !nullableText(input.message)) fail('snapshot_detail_invalid');
  const location = vector(input.location, 'snapshot_detail_invalid');
  const rotation = vector(input.rotation, 'snapshot_detail_invalid');
  const scale = vector(input.scale, 'snapshot_detail_invalid');
  const dimensions = vector(input.dimensions, 'snapshot_detail_invalid');
  if (input.name !== summary.name || input.type !== summary.type || (input.parent === null ? undefined : input.parent) !== summary.parentName
    || visibility.hide_viewport !== summary.visibility.hideViewport) fail('snapshot_detail_invalid');
  return {
    transform: Object.freeze({ location, rotation, scale }),
    dimensions,
    visibility: frozenVisibility({ ...summary.visibility, hideRender: visibility.hide_render, hideGet: visibility.hide_get }),
  };
}

function normalizedSource(value: unknown): SceneSnapshotSourceV1 {
  const input = record(value); const server = input === undefined ? undefined : record(input.server); const scene = input === undefined ? undefined : record(input.scene);
  if (input === undefined || input.schemaVersion !== SCENE_SNAPSHOT_SCHEMA_VERSION || server === undefined || scene === undefined
    || !text(server.protocolVersion) || !text(server.name) || (own(server, 'version') && !text(server.version))
    || !text(scene.name) || !text(scene.workspace) || !text(scene.mode) || (own(scene, 'activeObject') && !text(scene.activeObject))
    || !Array.isArray(scene.collections) || !Array.isArray(scene.objects)) fail('snapshot_output_invalid');
  const paths = new Set<string>(); const names = new Set<string>();
  const collections: SnapshotCollectionV1[] = scene.collections.map((value) => {
    const collection = record(value);
    if (collection === undefined || !text(collection.path) || (own(collection, 'parentPath') && !text(collection.parentPath))
      || !bool(collection.excluded) || !bool(collection.hideViewport) || !strings(collection.objectNames) || paths.has(collection.path)) fail('snapshot_output_invalid');
    paths.add(collection.path);
    return Object.freeze({ path: collection.path, ...(own(collection, 'parentPath') ? { parentPath: collection.parentPath as string } : {}), excluded: collection.excluded, hideViewport: collection.hideViewport, objectNames: sorted(collection.objectNames) });
  });
  const objects: SnapshotObjectV1[] = scene.objects.map((value) => {
    const object = record(value); const visibility = object === undefined ? undefined : record(object.visibility);
    if (object === undefined || !text(object.name) || !text(object.type) || (own(object, 'parentName') && !text(object.parentName))
      || !strings(object.collectionPaths) || object.collectionPaths.length === 0 || visibility === undefined || !bool(visibility.visible)
      || !bool(visibility.hideViewport) || (own(visibility, 'hideRender') && !bool(visibility.hideRender)) || (own(visibility, 'hideGet') && !bool(visibility.hideGet))
      || names.has(object.name)) fail('snapshot_output_invalid');
    names.add(object.name);
    const hasTransform = own(object, 'transform'); const hasDimensions = own(object, 'dimensions');
    const transform = hasTransform ? record(object.transform) : undefined;
    const dimensions = hasDimensions ? vector(object.dimensions, 'snapshot_output_invalid') : undefined;
    if (hasTransform !== hasDimensions || (hasTransform && (transform === undefined || !own(transform, 'location') || !own(transform, 'rotation') || !own(transform, 'scale')))) fail('snapshot_output_invalid');
    return Object.freeze({
      name: object.name, type: object.type, ...(own(object, 'parentName') ? { parentName: object.parentName as string } : {}),
      collectionPaths: sorted(object.collectionPaths),
      visibility: frozenVisibility({ visible: visibility.visible, hideViewport: visibility.hideViewport, ...(own(visibility, 'hideRender') ? { hideRender: visibility.hideRender as boolean } : {}), ...(own(visibility, 'hideGet') ? { hideGet: visibility.hideGet as boolean } : {}) }),
      ...(!hasTransform ? {} : { transform: frozenTransform({ location: transform!.location as readonly [number, number, number], rotation: transform!.rotation as readonly [number, number, number], scale: transform!.scale as readonly [number, number, number] }), dimensions: dimensions! }),
    });
  });
  if (objects.some((object) => object.parentName !== undefined && !names.has(object.parentName)) || (own(scene, 'activeObject') && !names.has(scene.activeObject as string))) fail('snapshot_output_invalid');
  return Object.freeze({
    schemaVersion: SCENE_SNAPSHOT_SCHEMA_VERSION,
    server: Object.freeze({ protocolVersion: server.protocolVersion, name: server.name, ...(own(server, 'version') ? { version: server.version as string } : {}) }),
    scene: Object.freeze({ name: scene.name, workspace: scene.workspace, ...(own(scene, 'activeObject') ? { activeObject: scene.activeObject as string } : {}), mode: scene.mode, collections: frozenArray([...collections].sort((left, right) => compare(left.path, right.path))), objects: frozenArray([...objects].sort((left, right) => compare(left.name, right.name))) }),
  });
}

function canonical(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') { if (Object.is(value, Number.NaN) || !Number.isFinite(value)) fail('snapshot_output_invalid'); return JSON.stringify(value); }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const input = record(value); if (input === undefined) return fail('snapshot_output_invalid');
  return `{${Object.keys(input).sort(compare).map((key) => `${JSON.stringify(key)}:${canonical(input[key])}`).join(',')}}`;
}

export function canonicalizeSnapshotSource(source: SceneSnapshotSourceV1): string { return canonical(normalizedSource(source)); }
export function fingerprintSnapshotSource(source: SceneSnapshotSourceV1): string { return createHash('sha256').update(canonicalizeSnapshotSource(source), 'utf8').digest('hex'); }
export function createSceneSnapshot(source: SceneSnapshotSourceV1, capturedAt: Date): SceneSnapshotV1 {
  const normalized = normalizedSource(source);
  let captured: string; try { captured = capturedAt.toISOString(); } catch { return fail('snapshot_output_invalid'); }
  return Object.freeze({ ...normalized, capturedAt: captured, sourceFingerprint: fingerprintSnapshotSource(normalized) });
}

export async function captureSceneSnapshot(session: McpSessionV1, capturedAt: Date): Promise<SceneSnapshotV1> {
  const initialized = await session.initialize();
  const tools = await session.listTools();
  requireTools(tools, SNAPSHOT_REQUIRED_TOOLS);
  const summary = adaptSummary(readToolPayload(parseToolCallResult(await session.callTool('get_objects_summary', {}))));
  for (const object of [...summary.objects].sort((left, right) => compare(left.name, right.name))) {
    if (!object.visibility.visible || object.type !== 'MESH') continue;
    const detail = adaptDetail(readToolPayload(parseToolCallResult(await session.callTool('get_object_detail_summary', { name: object.name }))), object);
    const index = summary.objects.findIndex((candidate) => candidate.name === object.name);
    summary.objects[index] = { ...object, ...detail };
  }
  return createSceneSnapshot({
    schemaVersion: SCENE_SNAPSHOT_SCHEMA_VERSION,
    server: { protocolVersion: initialized.protocolVersion, name: initialized.serverInfo.name, ...(initialized.serverInfo.version === undefined ? {} : { version: initialized.serverInfo.version }) },
    scene: { name: summary.sceneName, workspace: summary.workspace, ...(summary.activeObject === undefined ? {} : { activeObject: summary.activeObject }), mode: summary.mode, collections: summary.collections, objects: summary.objects },
  }, capturedAt);
}

export function writeSceneSnapshot(outputDirectory: string, snapshot: SceneSnapshotV1): string {
  const source = normalizedSource(snapshot);
  if (typeof snapshot.capturedAt !== 'string' || typeof snapshot.sourceFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(snapshot.sourceFingerprint)) fail('snapshot_output_invalid');
  let captured: string; try { captured = new Date(snapshot.capturedAt).toISOString(); } catch { return fail('snapshot_output_invalid'); }
  if (captured !== snapshot.capturedAt || snapshot.sourceFingerprint !== fingerprintSnapshotSource(source) || typeof outputDirectory !== 'string' || outputDirectory.trim() === '') fail('snapshot_output_invalid');
  try {
    if (existsSync(outputDirectory) && !statSync(outputDirectory).isDirectory()) fail('snapshot_output_invalid');
    mkdirSync(outputDirectory, { recursive: true });
    const artifactPath = join(outputDirectory, SCENE_SNAPSHOT_FILENAME);
    writeFileSync(artifactPath, `${JSON.stringify({ ...source, capturedAt: snapshot.capturedAt, sourceFingerprint: snapshot.sourceFingerprint }, null, 2)}\n`, 'utf8');
    return artifactPath;
  } catch (error) {
    if (error instanceof SnapshotError) throw error;
    return fail('snapshot_write_failed');
  }
}
