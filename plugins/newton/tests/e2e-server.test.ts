import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SERVER_PATH = join(import.meta.dirname, '..', 'scripts', 'mcp-server.ts');

function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'newton-e2e-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export function hybridRetrieval() { return 1; }\n');
  return root;
}

interface RpcResponse { jsonrpc: '2.0'; id: number | string | null; result?: unknown; error?: { code: number; message: string } }

interface Harness {
  call(method: string, params?: unknown): Promise<RpcResponse>;
  notify(method: string, params?: unknown): void;
  stderr(): string;
  stop(): Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}

function startServer(root: string): Harness {
  const child: ChildProcessWithoutNullStreams = spawn('node', ['--no-warnings', SERVER_PATH], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderrBuf = '';
  child.stderr.on('data', (d: Buffer) => { stderrBuf += d.toString(); });

  const pending = new Map<number, (msg: RpcResponse) => void>();
  const rl = createInterface({ input: child.stdout, terminal: false });
  rl.on('line', (line) => {
    if (line.trim() === '') return;
    const msg = JSON.parse(line) as RpcResponse;
    const resolve = typeof msg.id === 'number' ? pending.get(msg.id) : undefined;
    if (resolve !== undefined) {
      pending.delete(msg.id as number);
      resolve(msg);
    }
  });

  let nextId = 1;
  function call(method: string, params?: unknown): Promise<RpcResponse> {
    const id = nextId++;
    const promise = new Promise<RpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`"${method}" timed out waiting for a response`)), 5000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    return promise;
  }

  function notify(method: string, params?: unknown): void {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  function stop(): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
    return new Promise((resolve) => {
      child.on('exit', (code, signal) => resolve({ code, signal }));
      child.kill('SIGTERM');
    });
  }

  return { call, notify, stderr: () => stderrBuf, stop };
}

test('initialize returns the documented protocol version, capabilities, and server info', async () => {
  const server = startServer(fixtureRoot());
  const res = await server.call('initialize', { protocolVersion: '2024-11-05' });
  assert.deepEqual(res.result, {
    protocolVersion: '2024-11-05',
    capabilities: { tools: {} },
    serverInfo: { name: 'newton-knowledge', version: '0.1.0' },
  });
  await server.stop();
});

test('notifications/initialized produces no reply and does not crash the process', async () => {
  const server = startServer(fixtureRoot());
  server.notify('notifications/initialized');
  const res = await server.call('tools/list'); // still responsive afterward
  assert.ok(Array.isArray((res.result as { tools: unknown[] }).tools));
  await server.stop();
});

test('tools/list over the real subprocess returns all 5 documented tools', async () => {
  const server = startServer(fixtureRoot());
  const res = await server.call('tools/list');
  const names = (res.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name).sort();
  assert.deepEqual(names, ['get_entity', 'reindex', 'search', 'status', 'traverse']);
  await server.stop();
});

test('reindex then search finds real content through the real subprocess', async () => {
  const server = startServer(fixtureRoot());
  const reindexRes = await server.call('tools/call', { name: 'reindex', arguments: {} });
  assert.equal((reindexRes.result as { isError: boolean }).isError, false);

  const searchRes = await server.call('tools/call', { name: 'search', arguments: { query: 'hybridRetrieval' } });
  const payload = JSON.parse((searchRes.result as { content: Array<{ text: string }> }).content[0].text) as {
    hits: Array<{ path: string }>;
  };
  assert.equal(payload.hits[0].path, 'src/a.ts');
  await server.stop();
});

test('an unknown tool name is a protocol-level error over the real subprocess', async () => {
  const server = startServer(fixtureRoot());
  const res = await server.call('tools/call', { name: 'not-a-real-tool', arguments: {} });
  assert.equal(res.error?.code, -32601);
  await server.stop();
});

test('stderr stays empty across a normal session (no experimental-warning leakage)', async () => {
  const server = startServer(fixtureRoot());
  await server.call('initialize', {});
  await server.call('tools/list');
  await server.call('tools/call', { name: 'reindex', arguments: {} });
  assert.equal(server.stderr(), '');
  await server.stop();
});

test('SIGTERM shuts the process down cleanly (exit code 0, no signal-killed exit)', async () => {
  const server = startServer(fixtureRoot());
  await server.call('initialize', {});
  const { code, signal } = await server.stop();
  assert.equal(code, 0);
  assert.equal(signal, null);
});

test('mcp-server opens its database at .newton/db/knowledge.sqlite under the fixture root, not the old .newton/knowledge.db path', async () => {
  const root = fixtureRoot();
  const server = startServer(root);
  const statusRes = await server.call('tools/call', { name: 'status', arguments: {} });
  assert.equal((statusRes.result as { isError: boolean }).isError, false);
  assert.equal(
    existsSync(join(root, '.newton', 'db', 'knowledge.sqlite')),
    true,
    'expected .newton/db/knowledge.sqlite to exist once the store is opened',
  );
  assert.equal(
    existsSync(join(root, '.newton', 'knowledge.db')),
    false,
    'the pre-migration .newton/knowledge.db path must not be (re)created',
  );
  await server.stop();
});
