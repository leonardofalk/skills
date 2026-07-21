import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateSearchArgs, validateGetEntityArgs, validateTraverseArgs,
  validateReindexArgs, validateStatusArgs, ToolInputError,
} from '../scripts/lib/validators.ts';

test('validateSearchArgs accepts a minimal query and applies the default top_k', () => {
  assert.deepEqual(validateSearchArgs({ query: 'newton' }), { query: 'newton', topK: 8, kind: undefined });
});

test('validateSearchArgs honors a caller-supplied default top_k', () => {
  assert.deepEqual(validateSearchArgs({ query: 'newton' }, 3), { query: 'newton', topK: 3, kind: undefined });
});

test('validateSearchArgs accepts explicit top_k and kind, overriding the default', () => {
  assert.deepEqual(validateSearchArgs({ query: 'newton', top_k: 20, kind: 'task' }, 3), {
    query: 'newton', topK: 20, kind: 'task',
  });
});

const searchBad: Array<[string, unknown]> = [
  ['non-object', 'nope'],
  ['null', null],
  ['missing query', {}],
  ['empty query', { query: '' }],
  ['non-string query', { query: 5 }],
  ['top_k not integer', { query: 'x', top_k: 1.5 }],
  ['top_k too low', { query: 'x', top_k: 0 }],
  ['top_k too high', { query: 'x', top_k: 51 }],
  ['unknown kind', { query: 'x', kind: 'decision' }],
];
for (const [name, args] of searchBad) {
  test(`validateSearchArgs rejects ${name}`, () => {
    assert.throws(() => validateSearchArgs(args), ToolInputError);
  });
}

test('validateGetEntityArgs accepts a non-empty id', () => {
  assert.deepEqual(validateGetEntityArgs({ id: 'file:a.ts' }), { id: 'file:a.ts' });
});

const getEntityBad: Array<[string, unknown]> = [
  ['non-object', 5],
  ['missing id', {}],
  ['empty id', { id: '' }],
  ['non-string id', { id: 1 }],
];
for (const [name, args] of getEntityBad) {
  test(`validateGetEntityArgs rejects ${name}`, () => {
    assert.throws(() => validateGetEntityArgs(args), ToolInputError);
  });
}

test('validateTraverseArgs applies defaults when relation/depth are omitted', () => {
  assert.deepEqual(validateTraverseArgs({ entity_id: 'plan:demo' }), {
    entityId: 'plan:demo', relation: undefined, depth: 1,
  });
});

test('validateTraverseArgs accepts an explicit relation and depth', () => {
  assert.deepEqual(validateTraverseArgs({ entity_id: 'plan:demo', relation: 'has_task', depth: 3 }), {
    entityId: 'plan:demo', relation: 'has_task', depth: 3,
  });
});

const traverseBad: Array<[string, unknown]> = [
  ['missing entity_id', {}],
  ['empty entity_id', { entity_id: '' }],
  ['unknown relation', { entity_id: 'plan:demo', relation: 'wat' }],
  ['depth too low', { entity_id: 'plan:demo', depth: 0 }],
  ['depth too high', { entity_id: 'plan:demo', depth: 6 }],
  ['depth not integer', { entity_id: 'plan:demo', depth: 1.5 }],
];
for (const [name, args] of traverseBad) {
  test(`validateTraverseArgs rejects ${name}`, () => {
    assert.throws(() => validateTraverseArgs(args), ToolInputError);
  });
}

test('validateReindexArgs defaults to an empty paths array when arguments are omitted', () => {
  assert.deepEqual(validateReindexArgs(undefined), { paths: [] });
  assert.deepEqual(validateReindexArgs({}), { paths: [] });
});

test('validateReindexArgs accepts an explicit paths array', () => {
  assert.deepEqual(validateReindexArgs({ paths: ['a.ts', 'b.md'] }), { paths: ['a.ts', 'b.md'] });
});

const reindexBad: Array<[string, unknown]> = [
  ['non-object', 'nope'],
  ['paths not array', { paths: 'a.ts' }],
  ['paths entry not string', { paths: [1] }],
];
for (const [name, args] of reindexBad) {
  test(`validateReindexArgs rejects ${name}`, () => {
    assert.throws(() => validateReindexArgs(args), ToolInputError);
  });
}

test('validateStatusArgs accepts undefined and an empty object', () => {
  assert.doesNotThrow(() => validateStatusArgs(undefined));
  assert.doesNotThrow(() => validateStatusArgs({}));
});

test('validateStatusArgs rejects a non-object', () => {
  assert.throws(() => validateStatusArgs('nope'), ToolInputError);
});
