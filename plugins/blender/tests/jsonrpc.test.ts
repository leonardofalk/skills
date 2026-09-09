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
