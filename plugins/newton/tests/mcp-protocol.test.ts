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
