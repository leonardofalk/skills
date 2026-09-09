import { readFileSync } from 'node:fs';

export interface BridgeProfileV1 { schemaVersion: 1; command: string; args: string[]; env: Record<string, string>; cwd?: string; startupTimeoutMs: number; toolTimeoutMs: number; }
export const MIN_TIMEOUT_MS = 1_000 as const;
export const MAX_TIMEOUT_MS = 60_000 as const;
export type ProfileErrorCode = 'profile_read_failed' | 'profile_invalid_json' | 'profile_not_object' | 'profile_unknown_key' | 'profile_schema_version_invalid' | 'profile_command_invalid' | 'profile_args_invalid' | 'profile_env_invalid' | 'profile_env_secret_name' | 'profile_cwd_invalid' | 'profile_timeout_invalid';
export class BridgeProfileError extends Error {
  readonly code: ProfileErrorCode;

  constructor(code: ProfileErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'BridgeProfileError';
  }
}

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
