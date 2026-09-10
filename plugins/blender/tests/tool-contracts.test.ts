import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DOCTOR_REQUIRED_TOOLS,
  SNAPSHOT_REQUIRED_TOOLS,
  ToolContractError,
  parseToolCallResult,
  parseToolListResult,
  readToolPayload,
  requireTools,
} from '../scripts/lib/tool-contracts.ts';

const toolListError = (value: unknown) => assert.throws(
  () => parseToolListResult(value),
  (error: unknown) => error instanceof ToolContractError
    && error.code === 'tool_list_invalid'
    && !error.message.includes('private-payload'),
);

const toolResultError = (value: unknown, code: string) => assert.throws(
  () => parseToolCallResult(value),
  (error: unknown) => error instanceof ToolContractError
    && error.code === code
    && !error.message.includes('private-payload'),
);

test('exports the frozen doctor and snapshot requirements', () => {
  assert.deepEqual(DOCTOR_REQUIRED_TOOLS, ['get_objects_summary']);
  assert.deepEqual(SNAPSHOT_REQUIRED_TOOLS, ['get_objects_summary', 'get_object_detail_summary']);
  assert.ok(Object.isFrozen(DOCTOR_REQUIRED_TOOLS));
  assert.ok(Object.isFrozen(SNAPSHOT_REQUIRED_TOOLS));
});

test('parses independent immutable tool definitions', () => {
  const input = {
    tools: [{
      name: 'get_objects_summary',
      description: 'Read the scene',
      inputSchema: { type: 'object', properties: { detail: { type: 'boolean' } } },
    }],
  };
  const tools = parseToolListResult(input);

  assert.deepEqual(tools, input.tools);
  assert.notStrictEqual(tools, input.tools);
  assert.notStrictEqual(tools[0], input.tools[0]);
  assert.notStrictEqual(tools[0].inputSchema, input.tools[0].inputSchema);
  assert.ok(Object.isFrozen(tools));
  assert.ok(Object.isFrozen(tools[0]));
  assert.ok(Object.isFrozen(tools[0].inputSchema));
  assert.throws(() => { (tools as { name: string }[])[0].name = 'changed'; }, TypeError);
  assert.equal(tools[0].name, 'get_objects_summary');
});

test('accepts official tool metadata without retaining it', () => {
  const tools = parseToolListResult({
    tools: [{
      name: 'get_objects_summary',
      description: 'Read the scene',
      inputSchema: { type: 'object' },
      outputSchema: { type: 'object', properties: { objects: { type: 'array' } } },
      annotations: { readOnlyHint: true, destructiveHint: false },
    }],
  });

  requireTools(tools, DOCTOR_REQUIRED_TOOLS);
  assert.deepEqual(tools, [{
    name: 'get_objects_summary',
    description: 'Read the scene',
    inputSchema: { type: 'object' },
  }]);
  assert.equal('outputSchema' in tools[0], false);
  assert.equal('annotations' in tools[0], false);
});

test('rejects malformed tool lists without exposing values', () => {
  toolListError(null);
  toolListError([]);
  toolListError({ tools: [], extra: 'private-payload' });
  toolListError({ tools: [{ name: '', inputSchema: {} }] });
  toolListError({ tools: [{ name: '  ', inputSchema: {} }] });
  toolListError({ tools: [{ name: 'one' }, { name: 'one' }] });
  toolListError({ tools: [{ name: 'one', description: 1 }] });
  toolListError({ tools: [{ name: 'one', description: 'ok', extra: 'private-payload' }] });
  toolListError({ tools: [{ name: 'one', inputSchema: [] }] });
  toolListError({ tools: [{ name: 'one', inputSchema: null }] });
  toolListError({ tools: [{ name: 'one', inputSchema: 'private-payload' }] });
  toolListError({ tools: [{ name: 'one', outputSchema: [] }] });
  toolListError({ tools: [{ name: 'one', outputSchema: 'private-payload' }] });
  toolListError({ tools: [{ name: 'one', annotations: null }] });
  toolListError({ tools: [{ name: 'one', annotations: [] }] });
});

test('reports the first caller-ordered missing tool', () => {
  const tools = parseToolListResult({ tools: [{ name: 'get_objects_summary' }] });
  assert.throws(
    () => requireTools(tools, SNAPSHOT_REQUIRED_TOOLS),
    (error: unknown) => error instanceof ToolContractError
      && error.code === 'required_tool_missing'
      && error.message.includes('get_object_detail_summary'),
  );
});

test('parses successful text and structured tool results', () => {
  const textResult = parseToolCallResult({
    content: [{ type: 'text', text: '{"objects":[]}' }],
  });
  const structuredPayload = { objects: [{ name: 'Cube' }] };
  const structuredResult = parseToolCallResult({
    content: [{ type: 'text', text: 'ignored' }],
    structuredContent: structuredPayload,
    isError: false,
  });

  assert.deepEqual(readToolPayload(textResult), { objects: [] });
  assert.strictEqual(readToolPayload(structuredResult), structuredPayload);
  assert.ok(Object.isFrozen(textResult));
  assert.ok(Object.isFrozen(textResult.content));
  assert.ok(Object.isFrozen(textResult.content[0]));
});

test('rejects tool result errors and malformed result contracts', () => {
  toolResultError({ content: [{ type: 'text', text: 'private-payload' }], isError: true }, 'tool_result_error');
  toolResultError(null, 'tool_result_invalid');
  toolResultError([], 'tool_result_invalid');
  toolResultError({ content: [] }, 'tool_result_invalid');
  toolResultError({ content: [{ type: 'image', text: 'private-payload' }] }, 'tool_result_invalid');
  toolResultError({ content: [{ type: 'text', text: '' }] }, 'tool_result_invalid');
  toolResultError({ content: [{ type: 'text', text: 'ok', extra: true }] }, 'tool_result_invalid');
  toolResultError({ content: [{ type: 'text', text: 'ok' }], isError: 'true' }, 'tool_result_invalid');
  toolResultError({ content: [{ type: 'text', text: 'ok' }], unknown: 'private-payload' }, 'tool_result_invalid');
});

test('requires exactly one JSON text block when structured content is absent', () => {
  const multiple = parseToolCallResult({
    content: [{ type: 'text', text: '{"one":1}' }, { type: 'text', text: '{"two":2}' }],
  });
  const invalidJson = parseToolCallResult({ content: [{ type: 'text', text: 'private-payload' }] });

  assert.throws(
    () => readToolPayload(multiple),
    (error: unknown) => error instanceof ToolContractError
      && error.code === 'tool_payload_invalid'
      && !error.message.includes('one'),
  );
  assert.throws(
    () => readToolPayload(invalidJson),
    (error: unknown) => error instanceof ToolContractError
      && error.code === 'tool_payload_invalid'
      && !error.message.includes('private-payload'),
  );
});
