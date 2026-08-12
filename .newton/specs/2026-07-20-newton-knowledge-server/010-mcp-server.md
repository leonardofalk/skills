---
task: 10
slug: mcp-server
requires: [3, 9]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/scripts/mcp-server.ts
  - plugins/newton/tests/mcp-server.test.ts
---

# Task Ten — stdio MCP server entry point

Read `000-overview.md` first (Architecture diagram, Error Handling —
stdout stays JSON-RPC-only). Requires Task 3 (`mcp-protocol.ts`) and
Task 9 (`tools.ts`).

Split in two, matching the reindex-cli pattern (task 8): `createServer
(projectRoot)` is the unit-testable core — feed it raw lines, get back
serialized responses or `null`, no real stdin/stdout involved.
`runServer` wires that core to real `process.stdin`/`process.stdout`
and OS signals; it is exercised for real in task 12's subprocess E2E
test, not here, the same division of labor sub-project A's own plan
uses for its CLI mains.

**Grounded assumption (flag if wrong, one-line fix):** a plugin's MCP
server registered via `.mcp.json` is spawned with `cwd` set to the
invoking project's root — `runServer` reads `process.cwd()` for that
reason, with no invented environment variable standing in for it.

**Ordering guarantee:** `runServer` chains each line's async handling
onto a running promise so responses are written to stdout in the same
order their requests arrived, even though tool handlers are awaited —
today's handlers are all synchronous SQLite calls under the hood, but
the dispatcher contract (task 3) is `async`, so this guarantee is
enforced structurally rather than by accident.

**Interfaces (produced):**

```ts
export interface Server {
  handleLine(line: string): Promise<string | null>; // serialized JSON-RPC response, or null for notifications/blank lines
  close(): void;
  store: import('./lib/store.ts').Store; // exposed for test/lifecycle inspection only
}
export function createServer(projectRoot: string): Server;
export function runServer(projectRoot: string): void; // real stdin/stdout/signals
```

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/mcp-server.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../scripts/mcp-server.ts';

function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'newton-server-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export function hybridRetrieval() { return 1; }\n');
  return root;
}

test('handleLine responds to initialize with the documented shape', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}');
  const parsed = JSON.parse(out as string);
  assert.equal(parsed.result.serverInfo.name, 'newton-knowledge');
  assert.deepEqual(parsed.result.capabilities, { tools: {} });
  server.close();
});

test('handleLine returns null for a notification', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('{"jsonrpc":"2.0","method":"notifications/initialized"}');
  assert.equal(out, null);
  server.close();
});

test('handleLine returns null for a blank line without throwing', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('   ');
  assert.equal(out, null);
  server.close();
});

test('handleLine returns a PARSE_ERROR response for invalid JSON, prefixed with an id of null', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('not json at all');
  const parsed = JSON.parse(out as string);
  assert.equal(parsed.id, null);
  assert.equal(parsed.error.code, -32700);
  server.close();
});

test('handleLine lists all 5 tools via tools/list', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('{"jsonrpc":"2.0","id":2,"method":"tools/list"}');
  const parsed = JSON.parse(out as string);
  assert.deepEqual(parsed.result.tools.map((t: { name: string }) => t.name).sort(), [
    'get_entity', 'reindex', 'search', 'status', 'traverse',
  ]);
  server.close();
});

test('handleLine runs a real search tool call end to end against the fixture project', async () => {
  const root = fixtureRoot();
  const server = createServer(root);
  await server.handleLine('{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"reindex","arguments":{}}}');
  const out = await server.handleLine(
    '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"search","arguments":{"query":"hybridRetrieval"}}}',
  );
  const parsed = JSON.parse(out as string);
  assert.equal(parsed.result.isError, false);
  const payload = JSON.parse(parsed.result.content[0].text);
  assert.equal(payload.hits[0].path, 'src/a.ts');
  server.close();
});

test('close() actually closes the underlying SQLite handle', async () => {
  const server = createServer(fixtureRoot());
  assert.equal(server.store.db.isOpen, true);
  server.close();
  assert.equal(server.store.db.isOpen, false);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/mcp-server.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `plugins/newton/scripts/mcp-server.ts`**

```ts
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { loadConfig } from './lib/config.ts';
import { openStore, type Store } from './lib/store.ts';
import { createTools } from './lib/tools.ts';
import {
  createDispatcher, parseMessage, serializeMessage,
  JsonRpcParseError, ERROR_CODES, makeError,
} from './lib/mcp-protocol.ts';

const SERVER_INFO = { name: 'newton-knowledge', version: '0.1.0' };

export interface Server {
  handleLine(line: string): Promise<string | null>;
  close(): void;
  store: Store;
}

export function createServer(projectRoot: string): Server {
  const config = loadConfig(projectRoot);
  const store = openStore(join(projectRoot, '.newton', 'knowledge.db'));
  const tools = createTools({ store, projectRoot, knowledge: config.knowledge });
  const dispatch = createDispatcher(tools, SERVER_INFO);

  async function handleLine(line: string): Promise<string | null> {
    const trimmed = line.trim();
    if (trimmed === '') return null;
    let req;
    try {
      req = parseMessage(trimmed);
    } catch (e) {
      const message = e instanceof JsonRpcParseError ? e.message : String(e);
      return serializeMessage(makeError(null, ERROR_CODES.PARSE_ERROR, message));
    }
    const res = await dispatch(req);
    return res === null ? null : serializeMessage(res);
  }

  return { handleLine, close: () => store.close(), store };
}

export function runServer(projectRoot: string): void {
  const server = createServer(projectRoot);
  const rl = createInterface({ input: process.stdin, terminal: false });
  let queue: Promise<void> = Promise.resolve();

  rl.on('line', (line) => {
    queue = queue.then(async () => {
      try {
        const out = await server.handleLine(line);
        if (out !== null) process.stdout.write(out);
      } catch (e) {
        process.stderr.write(`unexpected dispatch failure: ${(e as Error).message}\n`);
      }
    });
  });

  const shutdown = (): void => {
    server.close();
    process.exit(0);
  };
  rl.on('close', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (import.meta.main) {
  runServer(process.cwd());
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/mcp-server.test.ts`
Expected: PASS — all tests, 0 failures. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/mcp-server.ts plugins/newton/tests/mcp-server.test.ts
git commit -m "$(cat <<'EOF'
feat: add the newton-knowledge stdio MCP server entry point

createServer is the unit-tested core (raw line in, serialized
response out); runServer wires it to real stdin/stdout/signals,
processing lines in order via a chained promise queue.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
