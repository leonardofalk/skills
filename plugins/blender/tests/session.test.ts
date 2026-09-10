import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import type { BridgeProfileV1 } from '../scripts/lib/profile.ts';
import { MAX_JSONRPC_LINE_BYTES } from '../scripts/lib/jsonrpc.ts';
import {
  McpSessionError,
  openMcpSession,
  type McpSessionV1,
  type McpSpawnOptionsV1,
  type McpSpawnV1,
  type McpStdioChildV1,
} from '../scripts/lib/session.ts';

type Request = { id?: number; method: string; params?: unknown };
type Server = (line: string, child: FakeChild) => void;

class FakeChild extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  exitCode: number | null = null;
  killed = false;
  readonly lines: string[] = [];
  readonly signals: Array<NodeJS.Signals | number | undefined> = [];
  private buffered = '';

  constructor(server: Server = () => {}) {
    super();
    this.stdin.on('data', (chunk: Buffer) => {
      this.buffered += chunk.toString('utf8');
      let index = this.buffered.indexOf('\n');
      while (index >= 0) {
        const line = this.buffered.slice(0, index);
        this.buffered = this.buffered.slice(index + 1);
        this.lines.push(line);
        server(line, this);
        index = this.buffered.indexOf('\n');
      }
    });
  }

  respond(value: unknown): void { this.stdout.write(`${JSON.stringify(value)}\n`); }
  line(value: string): void { this.stdout.write(`${value}\n`); }
  failStdout(): void { this.stdout.emit('error', new Error('private stdout error')); }
  failChild(): void { this.emit('error', new Error('private child error')); }
  exit(code = 0): void {
    this.exitCode = code;
    this.emit('exit', code, null);
    this.emit('close', code, null);
  }

  kill(signal?: NodeJS.Signals | number): boolean {
    this.signals.push(signal);
    if (this.exitCode !== null) return false;
    this.killed = true;
    return true;
  }
}

const profile = (changes: Partial<BridgeProfileV1> = {}): BridgeProfileV1 => ({
  schemaVersion: 1,
  command: 'C:\\bridge\\blender-mcp.exe',
  args: ['--stdio'],
  env: { BRIDGE_LOG: 'quiet', OVERWRITE: 'new' },
  cwd: 'C:\\bridge',
  startupTimeoutMs: 1_000,
  toolTimeoutMs: 1_000,
  ...changes,
});

function spawnFor(child: FakeChild, calls: Array<{ command: string; args: readonly string[]; options: McpSpawnOptionsV1 }>): McpSpawnV1 {
  return ((command: string, args: readonly string[], options: McpSpawnOptionsV1) => {
    calls.push({ command, args, options });
    return child as unknown as McpStdioChildV1;
  }) as McpSpawnV1;
}

function parse(line: string): Request { return JSON.parse(line) as Request; }

function standardServer(line: string, child: FakeChild): void {
  const request = parse(line);
  if (request.method === 'initialize') {
    child.respond({
      jsonrpc: '2.0',
      id: request.id,
      result: {
        protocolVersion: '2024-11-05',
        serverInfo: { name: 'Blender Lab', version: '1.0.0' },
        capabilities: { tools: { listChanged: false } },
        instructions: 'Read-only bridge\nUse the documented tools.',
      },
    });
  } else if (request.method === 'tools/list') {
    child.respond({ jsonrpc: '2.0', id: request.id, result: { tools: [{ name: 'get_objects_summary' }] } });
  } else if (request.method === 'tools/call') {
    child.respond({ jsonrpc: '2.0', id: request.id, result: { content: [{ type: 'text', text: '{"objects":[]}' }] } });
  }
}

async function sessionFor(
  child: FakeChild,
  changes: Partial<BridgeProfileV1> = {},
  environment: NodeJS.ProcessEnv = { INHERITED: 'yes', OVERWRITE: 'old' },
): Promise<{ session: McpSessionV1; calls: Array<{ command: string; args: readonly string[]; options: McpSpawnOptionsV1 }> }> {
  const calls: Array<{ command: string; args: readonly string[]; options: McpSpawnOptionsV1 }> = [];
  const session = await openMcpSession(profile(changes), { spawn: spawnFor(child, calls), environment });
  return { session, calls };
}

const rejects = async (promise: Promise<unknown>, code: string) => assert.rejects(
  promise,
  (error: unknown) => error instanceof McpSessionError
    && error.code === code
    && !error.message.includes('private')
    && !error.message.includes('C:\\bridge'),
);

test('runs the direct-executable transcript in order with immutable initialization data', async () => {
  const child = new FakeChild(standardServer);
  const { session, calls } = await sessionFor(child);
  const initialized = await session.initialize();
  const tools = await session.listTools();
  const called = await session.callTool('get_objects_summary');

  assert.deepEqual(child.lines.map(parse), [
    { id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'blender-plugin', version: '0.1.0' } } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
    { id: 3, method: 'tools/call', params: { name: 'get_objects_summary', arguments: {} } },
  ].map((request) => ({ jsonrpc: '2.0', ...request })));
  assert.deepEqual(initialized, {
    protocolVersion: '2024-11-05',
    serverInfo: { name: 'Blender Lab', version: '1.0.0' },
    capabilities: { tools: { listChanged: false } },
    instructions: 'Read-only bridge\nUse the documented tools.',
  });
  assert.ok(Object.isFrozen(initialized));
  assert.ok(Object.isFrozen(initialized.serverInfo));
  assert.ok(Object.isFrozen(initialized.capabilities));
  assert.deepEqual(tools, [{ name: 'get_objects_summary' }]);
  assert.deepEqual(called.content, [{ type: 'text', text: '{"objects":[]}' }]);
  assert.deepEqual(calls, [{
    command: 'C:\\bridge\\blender-mcp.exe',
    args: ['--stdio'],
    options: {
      cwd: 'C:\\bridge',
      env: { INHERITED: 'yes', OVERWRITE: 'new', BRIDGE_LOG: 'quiet' },
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  }]);
  await session.close();
});

test('uses the fixed cmd launcher form and initializes it', async () => {
  const child = new FakeChild(standardServer);
  const { session, calls } = await sessionFor(child, { command: 'C:\\bridge\\blender-mcp.cmd', args: [] });
  await session.initialize();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'cmd.exe');
  assert.deepEqual(calls[0].args, ['/d', '/s', '/c', 'C:\\bridge\\blender-mcp.cmd']);
  assert.equal(calls[0].options.shell, false);
  assert.deepEqual(calls[0].options.stdio, ['pipe', 'pipe', 'pipe']);
  await session.close();
});

test('rejects unsafe cmd and shell launch forms before spawning', async () => {
  const invalidProfiles: Partial<BridgeProfileV1>[] = [
    { command: 'C:\\bridge\\blender-mcp.cmd', args: ['--stdio'] },
    { command: 'C:\\bridge dir\\blender-mcp.cmd', args: [] },
    { command: "C:\\bridge\\bad'launcher.cmd", args: [] },
    { command: 'C:\\bridge\\bad"launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad|launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad&launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad;launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad`launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad$launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad<launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad>launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad(launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad)launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad!launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bad^launcher.cmd', args: [] },
    { command: 'C:\\bridge\\bash.exe', args: [] },
    { command: 'C:\\bridge\\sh.exe', args: [] },
    { command: 'C:\\bridge\\pwsh.exe', args: [] },
    { command: 'C:\\bridge\\bridge.ps1', args: [] },
  ];
  for (const changes of invalidProfiles) {
    const child = new FakeChild();
    const calls: Array<{ command: string; args: readonly string[]; options: McpSpawnOptionsV1 }> = [];
    await rejects(openMcpSession(profile(changes), { spawn: spawnFor(child, calls) }), 'bridge_start_failed');
    assert.equal(calls.length, 0);
  }
});

test('deduplicates concurrent initialization and serializes tool calls', async () => {
  let initializeRequest: Request | undefined;
  const child = new FakeChild((line) => {
    const request = parse(line);
    if (request.method === 'initialize') initializeRequest = request;
  });
  const { session } = await sessionFor(child);
  const first = session.initialize();
  const second = session.initialize();
  assert.equal(child.lines.length, 1);
  child.respond({ jsonrpc: '2.0', id: initializeRequest?.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'fake' }, capabilities: {} } });
  await Promise.all([first, second]);
  await session.initialize();
  assert.equal(child.lines.filter((line) => parse(line).method === 'initialize').length, 1);
  assert.equal(child.lines.filter((line) => parse(line).method === 'notifications/initialized').length, 1);

  const list = session.listTools();
  const call = session.callTool('get_objects_summary');
  assert.equal(child.lines.filter((line) => parse(line).method === 'tools/list').length, 1);
  assert.equal(child.lines.filter((line) => parse(line).method === 'tools/call').length, 0);
  child.respond({ jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'get_objects_summary' }] } });
  assert.equal(child.lines.filter((line) => parse(line).method === 'tools/call').length, 1);
  child.respond({ jsonrpc: '2.0', id: 3, result: { content: [{ type: 'text', text: '{}' }] } });
  await Promise.all([list, call]);
  await session.close();
});

test('rejects calls before initialization without writing', async () => {
  const child = new FakeChild();
  const { session } = await sessionFor(child);
  await rejects(session.listTools(), 'initialize_failed');
  await rejects(session.callTool('get_objects_summary'), 'initialize_failed');
  assert.equal(child.lines.length, 0);
  await session.close();
});

test('maps malformed, mismatched, and oversized stdout to protocol errors', async () => {
  for (const response of [
    '{not-json}',
    '{"jsonrpc":"2.0","id":999,"result":{}}',
    'x'.repeat(MAX_JSONRPC_LINE_BYTES + 1),
  ]) {
    const child = new FakeChild();
    const { session } = await sessionFor(child);
    const initializing = session.initialize();
    child.line(response);
    await rejects(initializing, 'protocol_error');
    await rejects(session.initialize(), 'session_closed');
    assert.ok(child.killed);
  }
});

test('maps remote errors without exposing remote messages', async () => {
  const initializeChild = new FakeChild((line, child) => {
    const request = parse(line);
    if (request.method === 'initialize') child.respond({ jsonrpc: '2.0', id: request.id, error: { code: -1, message: 'private remote init message' } });
  });
  const { session: failedInitialize } = await sessionFor(initializeChild);
  await rejects(failedInitialize.initialize(), 'initialize_failed');
  assert.equal(initializeChild.lines.filter((line) => parse(line).method === 'notifications/initialized').length, 0);

  const toolChild = new FakeChild((line, child) => {
    const request = parse(line);
    if (request.method === 'initialize') child.respond({ jsonrpc: '2.0', id: request.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'fake' }, capabilities: {} } });
    if (request.method === 'tools/call') child.respond({ jsonrpc: '2.0', id: request.id, error: { code: -1, message: 'private remote tool message' } });
  });
  const { session } = await sessionFor(toolChild);
  await session.initialize();
  await rejects(session.callTool('get_objects_summary'), 'remote_error');
  await session.close();
});

test('rejects every malformed initialization result as initialize_failed', async () => {
  const invalidResults: unknown[] = [
    null,
    { protocolVersion: '', serverInfo: { name: 'fake' }, capabilities: {} },
    { protocolVersion: 'bad\nversion', serverInfo: { name: 'fake' }, capabilities: {} },
    { protocolVersion: '2024-11-05', capabilities: {} },
    { protocolVersion: '2024-11-05', serverInfo: { name: '' }, capabilities: {} },
    { protocolVersion: '2024-11-05', serverInfo: { name: 'bad\rname' }, capabilities: {} },
    { protocolVersion: '2024-11-05', serverInfo: { name: 'fake', extra: true }, capabilities: {} },
    { protocolVersion: '2024-11-05', serverInfo: { name: 'fake', version: '' }, capabilities: {} },
    { protocolVersion: '2024-11-05', serverInfo: { name: 'fake', version: 'bad\nversion' }, capabilities: {} },
    { protocolVersion: '2024-11-05', serverInfo: { name: 'fake' }, capabilities: null },
    { protocolVersion: '2024-11-05', serverInfo: { name: 'fake' }, capabilities: [] },
    { protocolVersion: '2024-11-05', serverInfo: { name: 'fake' }, capabilities: {}, instructions: 42 },
    { protocolVersion: '2024-11-05', serverInfo: { name: 'fake' }, capabilities: {}, extra: true },
  ];
  for (const result of invalidResults) {
    const child = new FakeChild((line, fake) => {
      const request = parse(line);
      if (request.method === 'initialize') fake.respond({ jsonrpc: '2.0', id: request.id, result });
    });
    const { session } = await sessionFor(child);
    await rejects(session.initialize(), 'initialize_failed');
    assert.equal(child.lines.filter((line) => parse(line).method === 'notifications/initialized').length, 0);
    await rejects(session.initialize(), 'session_closed');
  }
});

test('times out startup and tool waits and kills once', async () => {
  const startupChild = new FakeChild();
  const { session: startupSession } = await sessionFor(startupChild);
  await rejects(startupSession.initialize(), 'timeout');
  assert.deepEqual(startupChild.signals, ['SIGTERM']);

  const toolChild = new FakeChild((line, child) => {
    const request = parse(line);
    if (request.method === 'initialize') child.respond({ jsonrpc: '2.0', id: request.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'fake' }, capabilities: {} } });
  });
  const { session: toolSession } = await sessionFor(toolChild);
  await toolSession.initialize();
  await rejects(toolSession.listTools(), 'timeout');
  assert.deepEqual(toolChild.signals, ['SIGTERM']);
});

test('maps stream and child lifecycle failures before and after initialization', async () => {
  for (const trigger of [
    (child: FakeChild) => child.failChild(),
    (child: FakeChild) => child.failStdout(),
    (child: FakeChild) => child.exit(),
  ]) {
    const before = new FakeChild();
    const { session: beforeSession } = await sessionFor(before);
    const initializing = beforeSession.initialize();
    trigger(before);
    await rejects(initializing, 'bridge_start_failed');

    const after = new FakeChild((line, child) => {
      const request = parse(line);
      if (request.method === 'initialize') {
        child.respond({ jsonrpc: '2.0', id: request.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'fake' }, capabilities: {} } });
      }
    });
    const { session: afterSession } = await sessionFor(after);
    await afterSession.initialize();
    const listing = afterSession.listTools();
    trigger(after);
    await rejects(listing, 'session_closed');
  }
});

test('converts synchronous spawn throws to a generic start failure', async () => {
  const throwingSpawn = (() => { throw new Error('private spawn command and arguments'); }) as McpSpawnV1;
  await rejects(openMcpSession(profile(), { spawn: throwingSpawn }), 'bridge_start_failed');
});

test('closes idempotently without removing independent child listeners', async () => {
  const child = new FakeChild(standardServer);
  let independentExitEvents = 0;
  child.on('exit', () => { independentExitEvents += 1; });
  const { session } = await sessionFor(child);
  await session.initialize();
  await session.close();
  await session.close();
  assert.equal(child.stdin.writableEnded, true);
  assert.deepEqual(child.signals, ['SIGTERM']);
  child.exit();
  assert.equal(independentExitEvents, 1);
});
