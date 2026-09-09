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
