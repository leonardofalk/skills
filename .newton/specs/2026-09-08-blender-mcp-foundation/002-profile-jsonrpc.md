---
task: 2
slug: profile-jsonrpc
requires: [1]
status: done
files:
  - plugins/blender/scripts/lib/profile.ts
  - plugins/blender/scripts/lib/jsonrpc.ts
  - plugins/blender/tests/profile.test.ts
  - plugins/blender/tests/jsonrpc.test.ts
---

# Task Two — Bridge profile and JSON-RPC primitives

Read `000-overview.md` first.

Create fail-closed boundaries for the launch input and line-delimited protocol.
Task 003 starts the validated command with `shell: false` and uses this decoder.

## Interfaces

Task 001 supplies the ESM plugin directory. This task supplies these interfaces
to tasks 003–005:

```ts
// profile.ts
export interface BridgeProfileV1 {
  schemaVersion: 1;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
  startupTimeoutMs: number;
  toolTimeoutMs: number;
}
export class BridgeProfileError extends Error {
  readonly code: ProfileErrorCode;
}
export type ProfileErrorCode =
  | 'profile_read_failed' | 'profile_invalid_json' | 'profile_not_object'
  | 'profile_unknown_key' | 'profile_schema_version_invalid'
  | 'profile_command_invalid' | 'profile_args_invalid' | 'profile_env_invalid'
  | 'profile_env_secret_name' | 'profile_cwd_invalid' | 'profile_timeout_invalid';
export const MIN_TIMEOUT_MS: 1_000;
export const MAX_TIMEOUT_MS: 60_000;
export function parseBridgeProfile(value: unknown): BridgeProfileV1;
export function loadBridgeProfile(path: string): BridgeProfileV1;

// jsonrpc.ts
export type JsonRpcId = string | number;
export interface JsonRpcRequestV2 {
  jsonrpc: '2.0'; id: JsonRpcId; method: string; params?: unknown;
}
export interface JsonRpcNotificationV2 {
  jsonrpc: '2.0'; method: string; params?: unknown;
}
export interface JsonRpcSuccessV2 {
  jsonrpc: '2.0'; id: JsonRpcId; result: unknown;
}
export interface JsonRpcFailureV2 {
  jsonrpc: '2.0'; id: JsonRpcId;
  error: { code: number; message: string; data?: unknown };
}
export type JsonRpcResponseV2 = JsonRpcSuccessV2 | JsonRpcFailureV2;
export class JsonRpcFrameError extends Error {
  readonly code: 'jsonrpc_invalid_frame' | 'jsonrpc_invalid_response' | 'jsonrpc_response_id_mismatch';
}
export const MAX_JSONRPC_LINE_BYTES: 1_048_576;
export function encodeRequest(id: JsonRpcId, method: string, params?: unknown): string;
export function encodeNotification(method: string, params?: unknown): string;
export function decodeResponseLine(line: string, expectedId: JsonRpcId): JsonRpcResponseV2;
```

The profile accepts exactly its six declared keys; integer timeouts are 1,000–60,000 ms.
Environment names cannot be secret-bearing terms, including `SSH_PRIVATE_KEY`, `PRIVATE_KEY`,
and `AWS_ACCESS_KEY_ID`; stable failures never expose profile contents. Both encoders write one
JSON value plus `\n`, rejecting circular, BigInt, function, symbol, non-finite, and otherwise
non-JSON values as `JsonRpcFrameError`; the decoder validates a bounded response line and id.

- [ ] **Step 1: Write failing tests**

Create `plugins/blender/tests/profile.test.ts`:

```ts
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MAX_TIMEOUT_MS, MIN_TIMEOUT_MS, BridgeProfileError, loadBridgeProfile, parseBridgeProfile } from '../scripts/lib/profile.ts';

const valid = () => ({ schemaVersion: 1, command: 'blender-mcp.cmd', args: ['--quiet'], env: { BRIDGE_LOG: '' }, cwd: 'C:\\bridge', startupTimeoutMs: MIN_TIMEOUT_MS, toolTimeoutMs: MAX_TIMEOUT_MS });
const rejects = (value: unknown, code: string) => assert.throws(() => parseBridgeProfile(value), (error: unknown) => error instanceof BridgeProfileError && error.code === code);

test('copies and freezes a valid exact v1 profile', () => {
  const input = valid();
  const profile = parseBridgeProfile(input);
  assert.deepEqual(profile, input);
  assert.notStrictEqual(profile.args, input.args);
  assert.notStrictEqual(profile.env, input.env);
  assert.ok(Object.isFrozen(profile) && Object.isFrozen(profile.args) && Object.isFrozen(profile.env));
});

test('accepts no cwd and rejects non-object, unknown, and schema-invalid profiles', () => {
  const input = valid(); delete input.cwd;
  assert.deepEqual(parseBridgeProfile(input), input);
  rejects(null, 'profile_not_object');
  rejects({ ...valid(), shell: true }, 'profile_unknown_key');
  rejects({ ...valid(), schemaVersion: 2 }, 'profile_schema_version_invalid');
});

test('rejects unsafe commands and malformed values', () => {
  rejects({ ...valid(), command: '' }, 'profile_command_invalid');
  rejects({ ...valid(), command: 'uvx --from bridge' }, 'profile_command_invalid');
  rejects({ ...valid(), command: 'powershell.exe' }, 'profile_command_invalid');
  rejects({ ...valid(), args: ['ok', 1] }, 'profile_args_invalid');
  rejects({ ...valid(), args: ['bad\nvalue'] }, 'profile_args_invalid');
  rejects({ ...valid(), cwd: '' }, 'profile_cwd_invalid');
  rejects({ ...valid(), startupTimeoutMs: MIN_TIMEOUT_MS - 1 }, 'profile_timeout_invalid');
  rejects({ ...valid(), toolTimeoutMs: 1.5 }, 'profile_timeout_invalid');
});

test('rejects invalid and secret-bearing environment entries without exposing values', () => {
  rejects({ ...valid(), env: [] }, 'profile_env_invalid');
  rejects({ ...valid(), env: { 'BAD-NAME': 'x' } }, 'profile_env_invalid');
  rejects({ ...valid(), env: { GOOD: 1 } }, 'profile_env_invalid');
  rejects({ ...valid(), env: { API_KEY: 'private-value' } }, 'profile_env_secret_name');
  rejects({ ...valid(), env: { blender_token: 'private-value' } }, 'profile_env_secret_name');
  rejects({ ...valid(), env: { SSH_PRIVATE_KEY: 'private-value' } }, 'profile_env_secret_name');
  rejects({ ...valid(), env: { PRIVATE_KEY: 'private-value' } }, 'profile_env_secret_name');
  rejects({ ...valid(), env: { AWS_ACCESS_KEY_ID: 'private-value' } }, 'profile_env_secret_name');
});

test('loads a JSON profile and reports stable read and JSON errors', () => {
  const directory = mkdtempSync(join(tmpdir(), 'blender-profile-'));
  try {
    const path = join(directory, 'profile.json');
    writeFileSync(path, JSON.stringify(valid()));
    assert.deepEqual(loadBridgeProfile(path), valid());
    writeFileSync(path, '{broken');
    assert.throws(() => loadBridgeProfile(path), (error: unknown) => error instanceof BridgeProfileError && error.code === 'profile_invalid_json' && error.message === 'profile is not valid JSON');
  } finally { rmSync(directory, { recursive: true, force: true }); }
  assert.throws(() => loadBridgeProfile('/no/such/profile.json'), (error: unknown) => error instanceof BridgeProfileError && error.code === 'profile_read_failed' && !error.message.includes('/no/such'));
});
```

Create `plugins/blender/tests/jsonrpc.test.ts`:

```ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JsonRpcFrameError, MAX_JSONRPC_LINE_BYTES, decodeResponseLine, encodeNotification, encodeRequest } from '../scripts/lib/jsonrpc.ts';

const rejects = (line: string, id: string | number, code: string) => assert.throws(() => decodeResponseLine(line, id), (error: unknown) => error instanceof JsonRpcFrameError && error.code === code);

test('encodes requests and notifications as exactly one line', () => {
  assert.equal(encodeRequest(1, 'tools/list'), '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n');
  assert.equal(encodeNotification('notifications/initialized'), '{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
});

test('rejects invalid outbound ids and methods before serialization', () => {
  assert.throws(() => encodeRequest(Number.NaN, 'tools/list'), JsonRpcFrameError);
  assert.throws(() => encodeRequest(1, ''), JsonRpcFrameError);
  assert.throws(() => encodeNotification('contains\nnewline'), JsonRpcFrameError);
});

test('rejects parameters that JSON would throw on or silently omit', () => {
  const circular: Record<string, unknown> = {}; circular.self = circular;
  const proxy = new Proxy({}, { getPrototypeOf: () => { throw new Error('blocked'); } });
  for (const params of [circular, { amount: 1n }, { omitted: undefined }, { callback: () => {} }, [1, undefined], new Map(), proxy]) {
    assert.throws(() => encodeRequest(1, 'tools/call', params), (error: unknown) => error instanceof JsonRpcFrameError && error.code === 'jsonrpc_invalid_frame');
  }
});

test('decodes matching success and remote-error responses', () => {
  assert.deepEqual(decodeResponseLine('{"jsonrpc":"2.0","id":2,"result":{"tools":[]}}', 2), { jsonrpc: '2.0', id: 2, result: { tools: [] } });
  assert.deepEqual(decodeResponseLine('{"jsonrpc":"2.0","id":"a","error":{"code":-1,"message":"no","data":{"safe":true}}}', 'a'), { jsonrpc: '2.0', id: 'a', error: { code: -1, message: 'no', data: { safe: true } } });
});

test('rejects malformed, oversized, and mismatched response lines', () => {
  rejects('{bad json}', 1, 'jsonrpc_invalid_frame');
  rejects('x'.repeat(MAX_JSONRPC_LINE_BYTES + 1), 1, 'jsonrpc_invalid_frame');
  rejects('{"jsonrpc":"2.0","id":1,"result":null}\n', 1, 'jsonrpc_invalid_frame');
  rejects('{"jsonrpc":"2.0","id":1,"result":null,"extra":true}', 1, 'jsonrpc_invalid_response');
  rejects('{"jsonrpc":"2.0","id":1,"result":null,"error":{"code":1,"message":"x"}}', 1, 'jsonrpc_invalid_response');
  rejects('{"jsonrpc":"2.0","id":2,"result":null}', 1, 'jsonrpc_response_id_mismatch');
});
```

- [ ] **Step 2: Run the focused tests and confirm the initial failure**

Run: `node --test plugins/blender/tests/profile.test.ts plugins/blender/tests/jsonrpc.test.ts`

Expected: FAIL — `ERR_MODULE_NOT_FOUND` because the two library modules have
not been created.

- [ ] **Step 3: Implement the deterministic parsers**

Create `plugins/blender/scripts/lib/profile.ts`:

```ts
import { readFileSync } from 'node:fs';

export interface BridgeProfileV1 { schemaVersion: 1; command: string; args: string[]; env: Record<string, string>; cwd?: string; startupTimeoutMs: number; toolTimeoutMs: number; }
export const MIN_TIMEOUT_MS = 1_000 as const;
export const MAX_TIMEOUT_MS = 60_000 as const;
export type ProfileErrorCode = 'profile_read_failed' | 'profile_invalid_json' | 'profile_not_object' | 'profile_unknown_key' | 'profile_schema_version_invalid' | 'profile_command_invalid' | 'profile_args_invalid' | 'profile_env_invalid' | 'profile_env_secret_name' | 'profile_cwd_invalid' | 'profile_timeout_invalid';
export class BridgeProfileError extends Error { readonly code: ProfileErrorCode; constructor(code: ProfileErrorCode, message: string) { super(message); this.code = code; this.name = 'BridgeProfileError'; } }

const keys = new Set(['schemaVersion', 'command', 'args', 'env', 'cwd', 'startupTimeoutMs', 'toolTimeoutMs']);
const shells = new Set(['sh', 'bash', 'zsh', 'fish', 'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe']);
const secretName = /(?:^|_)(?:api_?key|access_?key(?:_id)?|private_?key|secret|token|password|passwd|credential|authorization|auth)(?:_|$)/i;
const fail = (code: ProfileErrorCode, message: string): never => { throw new BridgeProfileError(code, message); };
const record = (value: unknown): Record<string, unknown> | undefined => typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const clean = (value: string): boolean => !/[\u0000\r\n]/.test(value);

function command(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '' || !clean(value)) return fail('profile_command_invalid', 'profile command is invalid');
  const base = value.replace(/\\/g, '/').split('/').at(-1)!.toLowerCase();
  if (shells.has(base) || /[|;&`$<>]/.test(value) || /\s-{1,2}[A-Za-z]/.test(value)) return fail('profile_command_invalid', 'profile command is invalid');
  return value;
}

function args(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !clean(item))) return fail('profile_args_invalid', 'profile arguments are invalid');
  return [...value] as string[];
}

function env(value: unknown): Record<string, string> {
  const input = record(value); if (input === undefined) return fail('profile_env_invalid', 'profile environment is invalid');
  const output: Record<string, string> = {};
  for (const [name, entry] of Object.entries(input)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || typeof entry !== 'string' || !clean(entry)) return fail('profile_env_invalid', 'profile environment is invalid');
    if (secretName.test(name)) return fail('profile_env_secret_name', 'profile environment contains a secret-bearing name');
    output[name] = entry;
  }
  return output;
}

function timeout(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) return fail('profile_timeout_invalid', 'profile timeout is invalid');
  return value;
}

export function parseBridgeProfile(value: unknown): BridgeProfileV1 {
  const input = record(value); if (input === undefined) return fail('profile_not_object', 'profile must be an object');
  if (Object.keys(input).some((key) => !keys.has(key))) return fail('profile_unknown_key', 'profile contains an unknown key');
  if (input.schemaVersion !== 1) return fail('profile_schema_version_invalid', 'profile schema version is invalid');
  if (input.cwd !== undefined && (typeof input.cwd !== 'string' || input.cwd.trim() === '' || !clean(input.cwd))) return fail('profile_cwd_invalid', 'profile working directory is invalid');
  const output: BridgeProfileV1 = { schemaVersion: 1, command: command(input.command), args: args(input.args), env: env(input.env), startupTimeoutMs: timeout(input.startupTimeoutMs), toolTimeoutMs: timeout(input.toolTimeoutMs), ...(input.cwd === undefined ? {} : { cwd: input.cwd }) };
  Object.freeze(output.args); Object.freeze(output.env); return Object.freeze(output);
}

export function loadBridgeProfile(path: string): BridgeProfileV1 {
  let text: string; try { text = readFileSync(path, 'utf8'); } catch { return fail('profile_read_failed', 'profile could not be read'); }
  try { return parseBridgeProfile(JSON.parse(text) as unknown); } catch (error) {
    if (error instanceof BridgeProfileError) throw error;
    return fail('profile_invalid_json', 'profile is not valid JSON');
  }
}
```

Create `plugins/blender/scripts/lib/jsonrpc.ts`:

```ts
export type JsonRpcId = string | number;
export interface JsonRpcRequestV2 { jsonrpc: '2.0'; id: JsonRpcId; method: string; params?: unknown; }
export interface JsonRpcNotificationV2 { jsonrpc: '2.0'; method: string; params?: unknown; }
export interface JsonRpcSuccessV2 { jsonrpc: '2.0'; id: JsonRpcId; result: unknown; }
export interface JsonRpcFailureV2 { jsonrpc: '2.0'; id: JsonRpcId; error: { code: number; message: string; data?: unknown }; }
export type JsonRpcResponseV2 = JsonRpcSuccessV2 | JsonRpcFailureV2;
export const MAX_JSONRPC_LINE_BYTES = 1_048_576 as const;
export type JsonRpcFrameErrorCode = 'jsonrpc_invalid_frame' | 'jsonrpc_invalid_response' | 'jsonrpc_response_id_mismatch';
export class JsonRpcFrameError extends Error { readonly code: JsonRpcFrameErrorCode; constructor(code: JsonRpcFrameErrorCode, message: string) { super(message); this.code = code; this.name = 'JsonRpcFrameError'; } }

const fail = (code: JsonRpcFrameErrorCode, message: string): never => { throw new JsonRpcFrameError(code, message); };
const record = (value: unknown): Record<string, unknown> | undefined => typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const id = (value: unknown): value is JsonRpcId => (typeof value === 'string' && value.length > 0) || (typeof value === 'number' && Number.isFinite(value));
const method = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && !/[\u0000\r\n]/.test(value);
const only = (value: Record<string, unknown>, names: string[]): boolean => Object.keys(value).every((name) => names.includes(name));

function jsonValue(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.every((item) => jsonValue(item, seen));
    return Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every((item) => jsonValue(item, seen));
  } finally { seen.delete(value); }
}

function serialize(message: JsonRpcRequestV2 | JsonRpcNotificationV2): string {
  let line: string;
  try {
    if (!jsonValue(message)) return fail('jsonrpc_invalid_frame', 'JSON-RPC message is not JSON-serializable');
    const output = JSON.stringify(message);
    if (typeof output !== 'string') return fail('jsonrpc_invalid_frame', 'JSON-RPC message is not JSON-serializable');
    line = output;
  } catch { return fail('jsonrpc_invalid_frame', 'JSON-RPC message is not JSON-serializable'); }
  if (Buffer.byteLength(line, 'utf8') > MAX_JSONRPC_LINE_BYTES) return fail('jsonrpc_invalid_frame', 'JSON-RPC frame exceeds the byte limit');
  return `${line}\n`;
}

export function encodeRequest(idValue: JsonRpcId, methodValue: string, params?: unknown): string {
  if (!id(idValue) || !method(methodValue)) return fail('jsonrpc_invalid_frame', 'JSON-RPC request is invalid');
  return serialize({ jsonrpc: '2.0', id: idValue, method: methodValue, ...(params === undefined ? {} : { params }) });
}

export function encodeNotification(methodValue: string, params?: unknown): string {
  if (!method(methodValue)) return fail('jsonrpc_invalid_frame', 'JSON-RPC notification is invalid');
  return serialize({ jsonrpc: '2.0', method: methodValue, ...(params === undefined ? {} : { params }) });
}

export function decodeResponseLine(line: string, expectedId: JsonRpcId): JsonRpcResponseV2 {
  if (line.includes('\r') || line.includes('\n') || Buffer.byteLength(line, 'utf8') > MAX_JSONRPC_LINE_BYTES) return fail('jsonrpc_invalid_frame', 'JSON-RPC frame is not one bounded line');
  let value: unknown; try { value = JSON.parse(line); } catch { return fail('jsonrpc_invalid_frame', 'JSON-RPC frame is not valid JSON'); }
  const response = record(value);
  if (response === undefined || response.jsonrpc !== '2.0' || !id(response.id)) return fail('jsonrpc_invalid_response', 'JSON-RPC response is invalid');
  const hasResult = Object.hasOwn(response, 'result');
  const hasError = Object.hasOwn(response, 'error');
  if (hasResult === hasError) return fail('jsonrpc_invalid_response', 'JSON-RPC response is invalid');
  if (hasResult && only(response, ['jsonrpc', 'id', 'result'])) {
    if (response.id !== expectedId) return fail('jsonrpc_response_id_mismatch', 'JSON-RPC response id does not match the request');
    return { jsonrpc: '2.0', id: response.id, result: response.result };
  }
  const error = record(response.error);
  if (!hasError || !only(response, ['jsonrpc', 'id', 'error']) || error === undefined || !only(error, ['code', 'message', 'data']) || typeof error.code !== 'number' || !Number.isFinite(error.code) || typeof error.message !== 'string') return fail('jsonrpc_invalid_response', 'JSON-RPC response is invalid');
  if (response.id !== expectedId) return fail('jsonrpc_response_id_mismatch', 'JSON-RPC response id does not match the request');
  return { jsonrpc: '2.0', id: response.id, error: { code: error.code, message: error.message, ...(Object.hasOwn(error, 'data') ? { data: error.data } : {}) } };
}
```

- [ ] **Step 4: Run passing checks**

Run: `node --test plugins/blender/tests/profile.test.ts plugins/blender/tests/jsonrpc.test.ts`

Expected: PASS — both test files complete with zero failures.

Run: `npm run validate && npm test`

Expected: PASS — marketplace validation succeeds and all tests meet the
configured coverage threshold.

- [ ] **Step 5: Commit Task Two**

Run: `git add plugins/blender/scripts/lib/profile.ts plugins/blender/scripts/lib/jsonrpc.ts plugins/blender/tests/profile.test.ts plugins/blender/tests/jsonrpc.test.ts && git commit -m "feat(blender): add profile and JSON-RPC primitives"`

Expected: one commit containing only the four declared Task Two files.
