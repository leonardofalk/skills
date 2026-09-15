import { createHash } from 'node:crypto';

export type HexSha256 = string & { readonly __hexSha256: unique symbol };
export type AxisV1 = 'X' | 'Y' | 'Z';
export type Bounds6 = readonly [number, number, number, number, number, number];

export type FdmContractErrorCode =
  | 'job_invalid'
  | 'artifact_ref_invalid'
  | 'snapshot_invalid'
  | 'fingerprint_invalid'
  | 'profile_mismatch'
  | 'path_invalid'
  | 'artifact_conflict';

export interface FdmJobV1 {
  readonly schemaVersion: 1;
  readonly profileName: 'creality-k2';
  readonly sourceSnapshot: {
    readonly path: string;
    readonly fingerprint: HexSha256;
  };
  readonly objectName: string;
  readonly targetHeightMm: number;
  readonly verticalAxis: AxisV1;
  readonly outputDirectory: string;
}

export class FdmContractError extends Error {
  readonly code: FdmContractErrorCode;
  readonly path: string;

  constructor(code: FdmContractErrorCode, path: string, message: string) {
    super(message);
    this.name = 'FdmContractError';
    this.code = code;
    this.path = path;
    Object.defineProperties(this, {
      code: { writable: false },
      path: { writable: false },
      name: { writable: false },
    });
  }
}

const HEX_SHA256 = /^[0-9a-f]{64}$/;
const OUTPUT_DIRECTORY = /^\/mnt\/[a-z]\/[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const JOB_KEYS = [
  'objectName',
  'outputDirectory',
  'profileName',
  'schemaVersion',
  'sourceSnapshot',
  'targetHeightMm',
  'verticalAxis',
] as const;
const SNAPSHOT_KEYS = ['fingerprint', 'path'] as const;

function fail(code: FdmContractErrorCode, path: string, message: string): never {
  throw new FdmContractError(code, path, message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

function pointerToken(value: string): string {
  return value.replaceAll('~', '~0').replaceAll('/', '~1');
}

function canonicalize(value: unknown, path: string, seen: Set<object>): string {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('job_invalid', path, 'Expected a finite number');
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) fail('job_invalid', path, 'Circular values are not canonical JSON');
    seen.add(value);
    const result = `[${value.map((item, index) => canonicalize(item, `${path}/${index}`, seen)).join(',')}]`;
    seen.delete(value);
    return result;
  }

  if (isPlainObject(value)) {
    if (seen.has(value)) fail('job_invalid', path, 'Circular values are not canonical JSON');
    seen.add(value);
    const result = `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key], `${path}/${pointerToken(key)}`, seen)}`)
      .join(',')}}`;
    seen.delete(value);
    return result;
  }

  fail('job_invalid', path, 'Value is not valid canonical JSON');
}

function validSnapshotPath(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('/') || !value.endsWith('/scene-snapshot.v1.json')) {
    return false;
  }
  if (/[\\\0\r\n]/.test(value)) return false;
  const segments = value.slice(1).split('/');
  return segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

export function parseHexSha256(value: unknown, path: string): HexSha256 {
  if (typeof value !== 'string' || !HEX_SHA256.test(value)) {
    fail('fingerprint_invalid', path, 'Expected a lowercase SHA-256 hexadecimal value');
  }
  return value as HexSha256;
}

export function parseBounds6(value: unknown, path: string): Bounds6 {
  if (
    !Array.isArray(value)
    || value.length !== 6
    || !value.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate))
    || value[0] > value[3]
    || value[1] > value[4]
    || value[2] > value[5]
  ) {
    fail('job_invalid', path, 'Expected ordered finite bounds [minX, minY, minZ, maxX, maxY, maxZ]');
  }
  return Object.freeze([...value]) as unknown as Bounds6;
}

export function canonicalJson(value: unknown): string {
  return canonicalize(value, '', new Set());
}

export function parseFdmJobV1(value: unknown): FdmJobV1 {
  if (!isPlainObject(value) || !hasExactKeys(value, JOB_KEYS)) {
    fail('job_invalid', '', 'Expected exactly the FdmJobV1 fields');
  }
  if (value.schemaVersion !== 1) fail('job_invalid', '/schemaVersion', 'Expected schema version 1');
  if (value.profileName !== 'creality-k2') {
    fail('profile_mismatch', '/profileName', 'Expected the creality-k2 profile');
  }

  if (!isPlainObject(value.sourceSnapshot) || !hasExactKeys(value.sourceSnapshot, SNAPSHOT_KEYS)) {
    fail('snapshot_invalid', '/sourceSnapshot', 'Expected exactly the source snapshot path and fingerprint');
  }
  if (!validSnapshotPath(value.sourceSnapshot.path)) {
    fail('path_invalid', '/sourceSnapshot/path', 'Expected an absolute POSIX scene-snapshot.v1.json path');
  }
  const snapshotFingerprint = parseHexSha256(
    value.sourceSnapshot.fingerprint,
    '/sourceSnapshot/fingerprint',
  );

  if (
    typeof value.objectName !== 'string'
    || value.objectName.trim() === ''
    || /[\0\r\n]/.test(value.objectName)
  ) {
    fail('job_invalid', '/objectName', 'Expected a non-empty Blender object name');
  }
  if (typeof value.targetHeightMm !== 'number' || !Number.isFinite(value.targetHeightMm) || value.targetHeightMm <= 0) {
    fail('job_invalid', '/targetHeightMm', 'Expected a positive finite target height');
  }
  if (value.verticalAxis !== 'X' && value.verticalAxis !== 'Y' && value.verticalAxis !== 'Z') {
    fail('job_invalid', '/verticalAxis', 'Expected X, Y, or Z');
  }
  if (typeof value.outputDirectory !== 'string' || !OUTPUT_DIRECTORY.test(value.outputDirectory)) {
    fail('path_invalid', '/outputDirectory', 'Expected a safe /mnt/<drive>/<segments> output directory');
  }

  const sourceSnapshot = Object.freeze({
    path: value.sourceSnapshot.path,
    fingerprint: snapshotFingerprint,
  });
  return Object.freeze({
    schemaVersion: 1,
    profileName: 'creality-k2',
    sourceSnapshot,
    objectName: value.objectName,
    targetHeightMm: value.targetHeightMm,
    verticalAxis: value.verticalAxis,
    outputDirectory: value.outputDirectory,
  });
}

export function fingerprintFdmJobV1(job: FdmJobV1): HexSha256 {
  const parsed = parseFdmJobV1(job);
  return createHash('sha256').update(canonicalJson(parsed)).digest('hex') as HexSha256;
}
