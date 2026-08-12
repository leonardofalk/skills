---
task: 12
slug: e2e-verification
requires: [10, 11]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/tests/e2e-server.test.ts
---

# Task Twelve — real subprocess protocol E2E test

Read `000-overview.md` first (Testing Strategy — E2E tier). Requires
Task 10 (`mcp-server.ts`) and Task 11 (manifests). This is the one
test in the whole plan that spawns the actual `mcp-server.ts` as a
real child process and speaks newline-delimited JSON-RPC over its
real stdin/stdout, exactly as a genuine MCP client would — closing the
gap every other task's tests deliberately left open by testing
`createServer`'s `handleLine` in-process instead.

Same E2E substitution sub-project A made and this plan already
inherited (Decision/Deviation section): `claude plugin eval` is
early-access gated on this machine, so this deterministic subprocess
test stands in for an eval case. **After this task, also run the
manual checklist below once, by hand** — it isn't part of the
automated suite because it requires an interactive `claude` session:

1. `claude plugin marketplace add <this repo path>` (or reuse the
   existing local marketplace registration).
2. `claude plugin install newton` (or reload if already installed).
3. Start a Claude Code session in a directory containing this plugin;
   confirm `newton-knowledge` appears among the session's available
   MCP tools; call `search` with a real query and confirm real hits.

- [ ] **Step 1: Write the test**

Create `plugins/newton/tests/e2e-server.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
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
```

- [ ] **Step 2: Run the test**

Run: `node --test plugins/newton/tests/e2e-server.test.ts`
Expected: PASS — all tests, 0 failures. This spawns real subprocesses;
if any test times out, check `node --version` is ≥ 24 on the `PATH`
used by the test runner.

Then the complete suite for the whole sub-project:
`node --test plugins/newton/tests/*.test.ts` → PASS, and confirm
coverage: `make test` reports ≥95% line/function coverage over
`plugins/newton/scripts/**` (both sub-projects A and C combined, since
they share one `scripts/` tree and one coverage gate).

- [ ] **Step 3: Run the manual install/invocation checklist**

Follow the three numbered steps in this task's introduction by hand.
Record the outcome in your own notes — this step is not automated and
does not block the commit below, but skipping it silently is not
acceptable; if it fails, open a follow-up rather than merge silently.

- [ ] **Step 4: Commit**

```bash
git add plugins/newton/tests/e2e-server.test.ts
git commit -m "$(cat <<'EOF'
test: add real-subprocess MCP protocol E2E test

Spawns mcp-server.ts for real and speaks newline-delimited JSON-RPC
over its actual stdin/stdout — initialize, tools/list, tools/call
happy and error paths, clean SIGTERM shutdown, empty stderr.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
