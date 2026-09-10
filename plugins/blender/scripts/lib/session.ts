import { spawn as spawnChild } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import type { BridgeProfileV1 } from './profile.ts';
import {
  JsonRpcFrameError,
  MAX_JSONRPC_LINE_BYTES,
  decodeResponseLine,
  encodeNotification,
  encodeRequest,
  type JsonRpcId,
  type JsonRpcResponseV2,
} from './jsonrpc.ts';
import {
  parseToolCallResult,
  parseToolListResult,
  type McpToolCallResultV1,
  type McpToolDefinitionV1,
} from './tool-contracts.ts';

export type McpSessionErrorCode =
  | 'bridge_start_failed'
  | 'initialize_failed'
  | 'timeout'
  | 'protocol_error'
  | 'remote_error'
  | 'stdio_write_failed'
  | 'session_closed';

export class McpSessionError extends Error {
  readonly code: McpSessionErrorCode;

  constructor(code: McpSessionErrorCode) {
    super(`MCP session failed: ${code}`);
    this.code = code;
    this.name = 'McpSessionError';
  }
}

export interface McpInitializeResultV1 {
  protocolVersion: string;
  serverInfo: { name: string; version?: string };
  capabilities: Record<string, unknown>;
  instructions?: string;
}

export interface McpStdioChildV1 {
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  exitCode: number | null;
  killed: boolean;
  kill(signal?: NodeJS.Signals | number): boolean;
  once(event: 'error' | 'exit' | 'close', listener: (...args: unknown[]) => void): unknown;
  removeListener(
    event: 'error' | 'exit' | 'close',
    listener: (...args: unknown[]) => void,
  ): unknown;
}

export interface McpSpawnOptionsV1 {
  cwd?: string;
  env: NodeJS.ProcessEnv;
  shell: false;
  stdio: ['pipe', 'pipe', 'pipe'];
}

export type McpSpawnV1 = (
  command: string,
  args: readonly string[],
  options: McpSpawnOptionsV1,
) => McpStdioChildV1;

export interface OpenMcpSessionOptionsV1 {
  spawn?: McpSpawnV1;
  environment?: NodeJS.ProcessEnv;
}

export interface McpSessionV1 {
  initialize(): Promise<McpInitializeResultV1>;
  listTools(): Promise<readonly McpToolDefinitionV1[]>;
  callTool(name: string, args?: Record<string, unknown>): Promise<McpToolCallResultV1>;
  close(): Promise<void>;
}

interface ResolvedLaunchV1 {
  command: string;
  args: readonly string[];
}

interface PendingRequestV1<T> {
  id: JsonRpcId;
  method: string;
  params?: unknown;
  timeoutMs: number;
  kind: 'initialize' | 'tool';
  resolve(value: T): void;
  reject(reason: unknown): void;
  parse(result: unknown): T;
  timer?: NodeJS.Timeout;
}

const shellBasenames = new Set([
  'sh', 'sh.exe', 'bash', 'bash.exe', 'zsh', 'zsh.exe', 'fish', 'fish.exe',
  'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe',
]);

const cmdUnsafePath = /[\s'"|&;`$<>()!^]/u;

function sessionError(code: McpSessionErrorCode): McpSessionError {
  return new McpSessionError(code);
}

function plainRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  try {
    return Object.getPrototypeOf(value) === Object.prototype ? value as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

function only(value: Record<string, unknown>, fields: readonly string[]): boolean {
  return Object.keys(value).every((field) => fields.includes(field));
}

function validText(value: unknown, allowEmpty = false): value is string {
  return typeof value === 'string' && (allowEmpty || value.trim() !== '') && !/[\r\n]/.test(value);
}

function immutableRecord(value: Record<string, unknown>): Record<string, unknown> {
  return Object.freeze({ ...value });
}

function validateInitializeResult(result: unknown): McpInitializeResultV1 {
  const root = plainRecord(result);
  if (root === undefined || !only(root, ['protocolVersion', 'serverInfo', 'capabilities', 'instructions']) || !validText(root.protocolVersion)) {
    throw sessionError('initialize_failed');
  }
  const serverInfo = plainRecord(root.serverInfo);
  if (serverInfo === undefined || !only(serverInfo, ['name', 'version']) || !validText(serverInfo.name)) {
    throw sessionError('initialize_failed');
  }
  if (Object.hasOwn(serverInfo, 'version') && !validText(serverInfo.version)) {
    throw sessionError('initialize_failed');
  }
  const capabilities = plainRecord(root.capabilities);
  if (capabilities === undefined || (Object.hasOwn(root, 'instructions') && typeof root.instructions !== 'string')) {
    throw sessionError('initialize_failed');
  }
  return Object.freeze({
    protocolVersion: root.protocolVersion,
    serverInfo: Object.freeze({
      name: serverInfo.name,
      ...(Object.hasOwn(serverInfo, 'version') ? { version: serverInfo.version as string } : {}),
    }),
    capabilities: immutableRecord(capabilities),
    ...(Object.hasOwn(root, 'instructions') ? { instructions: root.instructions as string } : {}),
  });
}

function resolveLaunch(profile: BridgeProfileV1): ResolvedLaunchV1 | undefined {
  const normalized = profile.command.replace(/\\/g, '/');
  const basename = normalized.slice(normalized.lastIndexOf('/') + 1).toLowerCase();
  const extensionStart = basename.lastIndexOf('.');
  const extension = extensionStart < 0 ? '' : basename.slice(extensionStart);
  if (shellBasenames.has(basename)) return undefined;
  if (extension === '' || extension === '.exe') {
    return { command: profile.command, args: [...profile.args] };
  }
  if (extension === '.cmd' && profile.args.length === 0 && !cmdUnsafePath.test(profile.command)) {
    return { command: 'cmd.exe', args: ['/d', '/s', '/c', profile.command] };
  }
  return undefined;
}

const defaultSpawn: McpSpawnV1 = (command, args, options) => spawnChild(command, [...args], options) as unknown as McpStdioChildV1;

class StdioMcpSession implements McpSessionV1 {
  private readonly child: McpStdioChildV1;
  private readonly profile: BridgeProfileV1;
  private readonly queue: Array<PendingRequestV1<unknown>> = [];
  private active: PendingRequestV1<unknown> | undefined;
  private initialized: McpInitializeResultV1 | undefined;
  private initializing: Promise<McpInitializeResultV1> | undefined;
  private closed = false;
  private closePromise: Promise<void> | undefined;
  private nextId = 1;
  private stdoutBuffer = Buffer.alloc(0);
  private readonly childErrorListener: (...args: unknown[]) => void;
  private readonly childExitListener: (...args: unknown[]) => void;
  private readonly childCloseListener: (...args: unknown[]) => void;
  private readonly stdoutDataListener: (chunk: Buffer | string) => void;
  private readonly stdoutErrorListener: () => void;
  private readonly stdinErrorListener: () => void;
  private readonly stderrDataListener: (chunk: Buffer | string) => void;

  constructor(child: McpStdioChildV1, profile: BridgeProfileV1) {
    this.child = child;
    this.profile = profile;
    this.childErrorListener = () => this.lifecycleFailure();
    this.childExitListener = () => this.lifecycleFailure();
    this.childCloseListener = () => this.lifecycleFailure();
    this.stdoutDataListener = (chunk) => this.readStdout(chunk);
    this.stdoutErrorListener = () => this.lifecycleFailure();
    this.stdinErrorListener = () => this.abort('stdio_write_failed');
    this.stderrDataListener = (chunk) => { process.stderr.write(chunk); };

    child.once('error', this.childErrorListener);
    child.once('exit', this.childExitListener);
    child.once('close', this.childCloseListener);
    child.stdout.on('data', this.stdoutDataListener);
    child.stdout.once('error', this.stdoutErrorListener);
    child.stdin.once('error', this.stdinErrorListener);
    child.stderr.on('data', this.stderrDataListener);
  }

  initialize(): Promise<McpInitializeResultV1> {
    if (this.closed) return Promise.reject(sessionError('session_closed'));
    if (this.initialized !== undefined) return Promise.resolve(this.initialized);
    if (this.initializing !== undefined) return this.initializing;
    this.initializing = this.request(
      'initialize',
      {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'blender-plugin', version: '0.1.0' },
      },
      this.profile.startupTimeoutMs,
      'initialize',
      (result) => validateInitializeResult(result),
    ).then((result) => {
      this.initialized = result;
      return result;
    }, (error) => {
      this.initializing = undefined;
      throw error;
    });
    return this.initializing;
  }

  listTools(): Promise<readonly McpToolDefinitionV1[]> {
    if (this.closed) return Promise.reject(sessionError('session_closed'));
    if (this.initialized === undefined) return Promise.reject(sessionError('initialize_failed'));
    return this.request('tools/list', undefined, this.profile.toolTimeoutMs, 'tool', parseToolListResult);
  }

  callTool(name: string, args?: Record<string, unknown>): Promise<McpToolCallResultV1> {
    if (this.closed) return Promise.reject(sessionError('session_closed'));
    if (this.initialized === undefined) return Promise.reject(sessionError('initialize_failed'));
    return this.request(
      'tools/call',
      { name, arguments: args ?? {} },
      this.profile.toolTimeoutMs,
      'tool',
      parseToolCallResult,
    );
  }

  close(): Promise<void> {
    if (this.closePromise !== undefined) return this.closePromise;
    this.abort('session_closed');
    return this.closePromise ?? Promise.resolve();
  }

  private request<T>(
    method: string,
    params: unknown,
    timeoutMs: number,
    kind: 'initialize' | 'tool',
    parse: (result: unknown) => T,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const pending: PendingRequestV1<T> = {
        id: this.nextId++, method, ...(params === undefined ? {} : { params }), timeoutMs, kind, resolve, reject, parse,
      };
      this.queue.push(pending as PendingRequestV1<unknown>);
      this.pump();
    });
  }

  private pump(): void {
    if (this.closed || this.active !== undefined) return;
    const pending = this.queue.shift();
    if (pending === undefined) return;
    this.active = pending;
    let line: string;
    try {
      line = encodeRequest(pending.id, pending.method, pending.params);
      pending.timer = setTimeout(() => this.abort('timeout'), pending.timeoutMs);
      this.child.stdin.write(line);
    } catch (error) {
      if (error instanceof JsonRpcFrameError) this.abort('protocol_error');
      else this.abort('stdio_write_failed');
    }
  }

  private writeInitializedNotification(): boolean {
    try {
      this.child.stdin.write(encodeNotification('notifications/initialized'));
      return true;
    } catch {
      this.abort('stdio_write_failed');
      return false;
    }
  }

  private readStdout(chunk: Buffer | string): void {
    if (this.closed) return;
    this.stdoutBuffer = Buffer.concat([this.stdoutBuffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    while (!this.closed) {
      const newline = this.stdoutBuffer.indexOf(0x0a);
      if (newline < 0) {
        if (this.stdoutBuffer.byteLength > MAX_JSONRPC_LINE_BYTES) this.abort('protocol_error');
        return;
      }
      const bytes = this.stdoutBuffer.subarray(0, newline);
      this.stdoutBuffer = this.stdoutBuffer.subarray(newline + 1);
      if (bytes.byteLength > MAX_JSONRPC_LINE_BYTES) {
        this.abort('protocol_error');
        return;
      }
      const lineBytes = bytes.byteLength > 0 && bytes[bytes.byteLength - 1] === 0x0d ? bytes.subarray(0, -1) : bytes;
      this.readResponse(lineBytes.toString('utf8'));
    }
  }

  private readResponse(line: string): void {
    const pending = this.active;
    if (pending === undefined) {
      this.abort('protocol_error');
      return;
    }
    let response: JsonRpcResponseV2;
    try {
      response = decodeResponseLine(line, pending.id);
    } catch (error) {
      if (error instanceof JsonRpcFrameError) this.abort('protocol_error');
      else this.abort('protocol_error');
      return;
    }
    if ('error' in response) {
      if (pending.kind === 'initialize') this.abort('initialize_failed');
      else this.finishReject(sessionError('remote_error'));
      return;
    }
    if (pending.kind === 'initialize') {
      let result: McpInitializeResultV1;
      try {
        result = pending.parse(response.result) as McpInitializeResultV1;
      } catch {
        this.abort('initialize_failed');
        return;
      }
      if (!this.writeInitializedNotification()) return;
      this.finishResolve(result);
      return;
    }
    try {
      this.finishResolve(pending.parse(response.result));
    } catch (error) {
      this.finishReject(error);
    }
  }

  private finishResolve(value: unknown): void {
    const pending = this.active;
    if (pending === undefined) return;
    this.active = undefined;
    if (pending.timer !== undefined) clearTimeout(pending.timer);
    pending.resolve(value);
    this.pump();
  }

  private finishReject(error: unknown): void {
    const pending = this.active;
    if (pending === undefined) return;
    this.active = undefined;
    if (pending.timer !== undefined) clearTimeout(pending.timer);
    pending.reject(error);
    this.pump();
  }

  private lifecycleFailure(): void {
    this.abort(this.initialized === undefined ? 'bridge_start_failed' : 'session_closed');
  }

  private abort(code: McpSessionErrorCode): void {
    if (this.closed) return;
    this.closed = true;
    const error = sessionError(code);
    if (this.active !== undefined) {
      if (this.active.timer !== undefined) clearTimeout(this.active.timer);
      this.active.reject(error);
      this.active = undefined;
    }
    for (const pending of this.queue.splice(0)) pending.reject(error);
    this.detach();
    try { this.child.stdin.end(); } catch { /* the error is already stable */ }
    if (this.child.exitCode === null && !this.child.killed) {
      try { this.child.kill('SIGTERM'); } catch { /* the error is already stable */ }
    }
    this.closePromise = Promise.resolve();
  }

  private detach(): void {
    this.child.removeListener('error', this.childErrorListener);
    this.child.removeListener('exit', this.childExitListener);
    this.child.removeListener('close', this.childCloseListener);
    this.child.stdout.removeListener('data', this.stdoutDataListener);
    this.child.stdout.removeListener('error', this.stdoutErrorListener);
    this.child.stdin.removeListener('error', this.stdinErrorListener);
    this.child.stderr.removeListener('data', this.stderrDataListener);
  }
}

export function openMcpSession(
  profile: BridgeProfileV1,
  options: OpenMcpSessionOptionsV1 = {},
): Promise<McpSessionV1> {
  const launch = resolveLaunch(profile);
  if (launch === undefined) return Promise.reject(sessionError('bridge_start_failed'));
  const environment = { ...(options.environment ?? process.env), ...profile.env };
  const spawnOptions: McpSpawnOptionsV1 = {
    ...(profile.cwd === undefined ? {} : { cwd: profile.cwd }),
    env: environment,
    shell: false,
    stdio: ['pipe', 'pipe', 'pipe'],
  };
  let child: McpStdioChildV1;
  try {
    child = (options.spawn ?? defaultSpawn)(launch.command, launch.args, spawnOptions);
  } catch {
    return Promise.reject(sessionError('bridge_start_failed'));
  }
  try {
    return Promise.resolve(new StdioMcpSession(child, profile));
  } catch {
    return Promise.reject(sessionError('bridge_start_failed'));
  }
}
