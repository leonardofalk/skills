---
task: 3
slug: mcp-protocol
requires: []
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/scripts/lib/mcp-protocol.ts
  - plugins/newton/tests/mcp-protocol.test.ts
---

# Task Three — hand-rolled MCP/JSON-RPC dispatcher

Read `000-overview.md` first (Decisions 4–5, tool surface, Error
Handling). No `@modelcontextprotocol/sdk` — MCP's stdio transport is
newline-delimited JSON-RPC 2.0. This module implements exactly the
subset Newton's server needs: `initialize`, `notifications/initialized`,
`tools/list`, `tools/call`. It is transport-agnostic (works on plain
`JsonRpcRequest` objects) so it is fully unit-testable without a
subprocess; task 10 wires it to real stdin/stdout lines.

**MCP tool-error convention (load-bearing, don't get this backwards):**
a malformed `tools/call` (bad tool name, arguments that fail
`validate`) is a **JSON-RPC protocol error** (`-32601`/`-32602`) — the
client made an invalid request. A tool whose `handler` throws once
arguments are valid (e.g. a DB error) is **not** a protocol error: it
is a normal JSON-RPC **success** whose result has `isError: true`, so
the calling LLM can see and react to the failure text. Getting these
two paths swapped breaks well-behaved MCP clients.

**Interfaces (produced):**

```ts
export interface JsonRpcRequest { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: unknown }
export interface JsonRpcSuccess { jsonrpc: '2.0'; id: string | number | null; result: unknown }
export interface JsonRpcFailure { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } }
export type JsonRpcResponse = JsonRpcSuccess | JsonRpcFailure;

export const ERROR_CODES: {
  PARSE_ERROR: -32700; INVALID_REQUEST: -32600; METHOD_NOT_FOUND: -32601;
  INVALID_PARAMS: -32602; INTERNAL_ERROR: -32603;
};
export class JsonRpcParseError extends Error {}

export function parseMessage(line: string): JsonRpcRequest;
export function serializeMessage(response: JsonRpcResponse): string; // adds trailing "\n"
export function isNotification(req: JsonRpcRequest): boolean;
export function makeResult(id: string | number | null, result: unknown): JsonRpcSuccess;
export function makeError(id: string | number | null, code: number, message: string): JsonRpcFailure;

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  validate: (args: unknown) => void;              // throws on invalid input
  handler: (args: unknown) => Promise<unknown> | unknown;
}
export interface ServerInfo { name: string; version: string }
export function createDispatcher(tools: ToolDef[], serverInfo: ServerInfo): (req: JsonRpcRequest) => Promise<JsonRpcResponse | null>;
```

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/mcp-protocol.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMessage, serializeMessage, isNotification, makeResult, makeError,
  createDispatcher, ERROR_CODES, JsonRpcParseError,
  type JsonRpcRequest, type ToolDef,
} from '../scripts/lib/mcp-protocol.ts';

test('parseMessage accepts a well-formed request', () => {
  const req = parseMessage('{"jsonrpc":"2.0","id":1,"method":"tools/list"}');
  assert.deepEqual(req, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: undefined });
});

test('parseMessage accepts a notification (no id)', () => {
  const req = parseMessage('{"jsonrpc":"2.0","method":"notifications/initialized"}');
  assert.equal(isNotification(req), true);
});

test('parseMessage passes params through untouched', () => {
  const req = parseMessage('{"jsonrpc":"2.0","id":"a","method":"tools/call","params":{"name":"search","arguments":{"query":"x"}}}');
  assert.deepEqual(req.params, { name: 'search', arguments: { query: 'x' } });
});

const badMessages: Array<[string, string]> = [
  ['invalid JSON', 'not json'],
  ['not an object', '[1,2,3]'],
  ['wrong jsonrpc version', '{"jsonrpc":"1.0","method":"x"}'],
  ['missing method', '{"jsonrpc":"2.0"}'],
  ['empty method', '{"jsonrpc":"2.0","method":""}'],
  ['non-string method', '{"jsonrpc":"2.0","method":5}'],
  ['object id', '{"jsonrpc":"2.0","id":{},"method":"x"}'],
];
for (const [name, line] of badMessages) {
  test(`parseMessage rejects ${name}`, () => {
    assert.throws(() => parseMessage(line), JsonRpcParseError);
  });
}

test('serializeMessage adds exactly one trailing newline', () => {
  const s = serializeMessage(makeResult(1, { ok: true }));
  assert.equal(s, '{"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n');
});

test('makeResult and makeError build the documented shapes', () => {
  assert.deepEqual(makeResult(1, { a: 1 }), { jsonrpc: '2.0', id: 1, result: { a: 1 } });
  assert.deepEqual(makeError(1, -32602, 'bad'), { jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'bad' } });
});

function req(method: string, params?: unknown, id: string | number | null = 1): JsonRpcRequest {
  return { jsonrpc: '2.0', id: id ?? undefined, method, params };
}

function notif(method: string, params?: unknown): JsonRpcRequest {
  return { jsonrpc: '2.0', method, params };
}

const echoTool: ToolDef = {
  name: 'echo',
  description: 'echoes its input',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  validate: (args) => {
    if (typeof (args as { text?: unknown } | undefined)?.text !== 'string') {
      throw new Error('"text" must be a string');
    }
  },
  handler: (args) => ({ echoed: (args as { text: string }).text }),
};

const explodingTool: ToolDef = {
  name: 'explode',
  description: 'always throws',
  inputSchema: { type: 'object', properties: {} },
  validate: () => {},
  handler: () => {
    throw new Error('boom');
  },
};

test('initialize returns protocol version, tools capability, and server info', async () => {
  const dispatch = createDispatcher([echoTool], { name: 'newton-knowledge', version: '0.1.0' });
  const res = await dispatch(req('initialize', { protocolVersion: '2024-11-05' }));
  assert.equal(res?.jsonrpc, '2.0');
  assert.deepEqual((res as { result: unknown }).result, {
    protocolVersion: '2024-11-05',
    capabilities: { tools: {} },
    serverInfo: { name: 'newton-knowledge', version: '0.1.0' },
  });
});

test('notifications/initialized produces no response', async () => {
  const dispatch = createDispatcher([echoTool], { name: 'n', version: '0' });
  const res = await dispatch(notif('notifications/initialized'));
  assert.equal(res, null);
});

test('any notification (no id) produces no response, even tools/call', async () => {
  const dispatch = createDispatcher([echoTool], { name: 'n', version: '0' });
  const res = await dispatch(notif('tools/call', { name: 'echo', arguments: { text: 'hi' } }));
  assert.equal(res, null);
});

test('tools/list returns name, description, and inputSchema for every registered tool', async () => {
  const dispatch = createDispatcher([echoTool, explodingTool], { name: 'n', version: '0' });
  const res = await dispatch(req('tools/list'));
  assert.deepEqual((res as { result: { tools: unknown[] } }).result.tools, [
    { name: 'echo', description: 'echoes its input', inputSchema: echoTool.inputSchema },
    { name: 'explode', description: 'always throws', inputSchema: explodingTool.inputSchema },
  ]);
});

test('tools/call happy path returns isError: false with JSON-stringified content', async () => {
  const dispatch = createDispatcher([echoTool], { name: 'n', version: '0' });
  const res = await dispatch(req('tools/call', { name: 'echo', arguments: { text: 'hi' } }));
  assert.deepEqual((res as { result: unknown }).result, {
    content: [{ type: 'text', text: JSON.stringify({ echoed: 'hi' }) }],
    isError: false,
  });
});

test('tools/call with an unknown tool name is a protocol-level METHOD_NOT_FOUND error', async () => {
  const dispatch = createDispatcher([echoTool], { name: 'n', version: '0' });
  const res = await dispatch(req('tools/call', { name: 'nope', arguments: {} }));
  assert.equal((res as { error: { code: number } }).error.code, ERROR_CODES.METHOD_NOT_FOUND);
});

test('tools/call with invalid arguments is a protocol-level INVALID_PARAMS error, handler never runs', async () => {
  let ran = false;
  const tool: ToolDef = { ...echoTool, handler: (a) => { ran = true; return echoTool.handler(a); } };
  const dispatch = createDispatcher([tool], { name: 'n', version: '0' });
  const res = await dispatch(req('tools/call', { name: 'echo', arguments: { text: 123 } }));
  assert.equal((res as { error: { code: number } }).error.code, ERROR_CODES.INVALID_PARAMS);
  assert.equal(ran, false);
});

test('tools/call whose handler throws is a successful response with isError: true, not a protocol error', async () => {
  const dispatch = createDispatcher([explodingTool], { name: 'n', version: '0' });
  const res = await dispatch(req('tools/call', { name: 'explode', arguments: {} }));
  assert.equal('error' in (res as object), false);
  assert.deepEqual((res as { result: unknown }).result, { content: [{ type: 'text', text: 'boom' }], isError: true });
});

test('an unknown top-level method is METHOD_NOT_FOUND', async () => {
  const dispatch = createDispatcher([echoTool], { name: 'n', version: '0' });
  const res = await dispatch(req('nonsense/method'));
  assert.equal((res as { error: { code: number } }).error.code, ERROR_CODES.METHOD_NOT_FOUND);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/mcp-protocol.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/mcp-protocol.ts`**

```ts
export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcSuccess { jsonrpc: '2.0'; id: string | number | null; result: unknown }
export interface JsonRpcFailure { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } }
export type JsonRpcResponse = JsonRpcSuccess | JsonRpcFailure;

export const ERROR_CODES = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export class JsonRpcParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JsonRpcParseError';
  }
}

export function parseMessage(line: string): JsonRpcRequest {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch (e) {
    throw new JsonRpcParseError(`invalid JSON: ${(e as Error).message}`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new JsonRpcParseError('message must be a JSON object');
  }
  const obj = data as Record<string, unknown>;
  if (obj.jsonrpc !== '2.0') throw new JsonRpcParseError('"jsonrpc" must be "2.0"');
  if (typeof obj.method !== 'string' || obj.method === '') {
    throw new JsonRpcParseError('"method" must be a non-empty string');
  }
  if (obj.id !== undefined && obj.id !== null && typeof obj.id !== 'string' && typeof obj.id !== 'number') {
    throw new JsonRpcParseError('"id" must be a string, number, or null');
  }
  return { jsonrpc: '2.0', id: obj.id as string | number | null | undefined, method: obj.method, params: obj.params };
}

export function serializeMessage(response: JsonRpcResponse): string {
  return `${JSON.stringify(response)}\n`;
}

export function isNotification(req: JsonRpcRequest): boolean {
  return req.id === undefined;
}

export function makeResult(id: string | number | null, result: unknown): JsonRpcSuccess {
  return { jsonrpc: '2.0', id, result };
}

export function makeError(id: string | number | null, code: number, message: string): JsonRpcFailure {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  validate: (args: unknown) => void;
  handler: (args: unknown) => Promise<unknown> | unknown;
}

export interface ServerInfo { name: string; version: string }

export function createDispatcher(tools: ToolDef[], serverInfo: ServerInfo) {
  const toolsByName = new Map(tools.map((t) => [t.name, t]));

  return async function dispatch(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const id = req.id ?? null;
    const notification = isNotification(req);
    const respond = (build: () => JsonRpcResponse): JsonRpcResponse | null => (notification ? null : build());

    if (req.method === 'notifications/initialized') return null;

    if (req.method === 'initialize') {
      return respond(() => makeResult(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo,
      }));
    }

    if (req.method === 'tools/list') {
      return respond(() => makeResult(id, {
        tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
      }));
    }

    if (req.method === 'tools/call') {
      const params = req.params as { name?: unknown; arguments?: unknown } | undefined;
      if (typeof params?.name !== 'string') {
        return respond(() => makeError(id, ERROR_CODES.INVALID_PARAMS, '"params.name" must be a string'));
      }
      const tool = toolsByName.get(params.name);
      if (tool === undefined) {
        return respond(() => makeError(id, ERROR_CODES.METHOD_NOT_FOUND, `unknown tool "${params.name}"`));
      }
      try {
        tool.validate(params.arguments);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return respond(() => makeError(id, ERROR_CODES.INVALID_PARAMS, message));
      }
      try {
        const output = await tool.handler(params.arguments);
        return respond(() => makeResult(id, { content: [{ type: 'text', text: JSON.stringify(output) }], isError: false }));
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return respond(() => makeResult(id, { content: [{ type: 'text', text: message }], isError: true }));
      }
    }

    return respond(() => makeError(id, ERROR_CODES.METHOD_NOT_FOUND, `unknown method "${req.method}"`));
  };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/mcp-protocol.test.ts`
Expected: PASS — all tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/mcp-protocol.ts plugins/newton/tests/mcp-protocol.test.ts
git commit -m "$(cat <<'EOF'
feat: add hand-rolled MCP JSON-RPC dispatcher, no SDK dependency

initialize/tools-list/tools-call subset over newline-delimited
JSON-RPC 2.0; malformed calls are protocol errors, handler failures
are isError:true tool results per MCP convention.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
