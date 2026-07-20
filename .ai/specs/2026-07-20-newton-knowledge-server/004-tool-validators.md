---
task: 4
slug: tool-validators
requires: []
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/lib/validators.ts
  - plugins/newton/tests/validators.test.ts
---

# Task Four — MCP tool input validators

Read `000-overview.md` first (tool JSON schemas, Error Handling). Each
function both validates its raw `unknown` input **and** returns a
typed, defaulted args object — task 9 (`tools.ts`) uses each function
twice: once as a `ToolDef.validate` (protocol layer just needs it to
throw or not; TypeScript allows a function returning a value where
`(args: unknown) => void` is expected — the same relaxation
`Array.prototype.forEach` callbacks rely on) and once inside its own
`handler` to get typed arguments. Re-validating is cheap and keeps
`tools.ts` simple — no separate "already-validated" cache.

These functions stay config-agnostic (no file reads): `search`'s
`top_k` default is threaded in as a parameter by the caller, sourced
from `newton.yml`'s `knowledge.default_top_k` (task 1).

**Interfaces (produced):**

```ts
export class ToolInputError extends Error {}

export interface SearchArgs { query: string; topK: number; kind?: 'file' | 'plan' | 'task' }
export interface GetEntityArgs { id: string }
export interface TraverseArgs { entityId: string; relation?: 'has_task' | 'requires' | 'touches'; depth: number }
export interface ReindexArgs { paths: string[] }

export function validateSearchArgs(args: unknown, defaultTopK?: number): SearchArgs;
export function validateGetEntityArgs(args: unknown): GetEntityArgs;
export function validateTraverseArgs(args: unknown): TraverseArgs;
export function validateReindexArgs(args: unknown): ReindexArgs;
export function validateStatusArgs(args: unknown): void;
```

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/validators.test.ts`:

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/validators.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/validators.ts`**

```ts
export class ToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolInputError';
  }
}

export interface SearchArgs { query: string; topK: number; kind?: 'file' | 'plan' | 'task' }
export interface GetEntityArgs { id: string }
export interface TraverseArgs { entityId: string; relation?: 'has_task' | 'requires' | 'touches'; depth: number }
export interface ReindexArgs { paths: string[] }

const ENTITY_KINDS = ['file', 'plan', 'task'] as const;
const RELATION_KINDS = ['has_task', 'requires', 'touches'] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateSearchArgs(args: unknown, defaultTopK = 8): SearchArgs {
  if (!isRecord(args)) throw new ToolInputError('arguments must be an object');
  if (typeof args.query !== 'string' || args.query.length === 0) {
    throw new ToolInputError('"query" must be a non-empty string');
  }
  let topK = defaultTopK;
  if (args.top_k !== undefined) {
    if (typeof args.top_k !== 'number' || !Number.isInteger(args.top_k) || args.top_k < 1 || args.top_k > 50) {
      throw new ToolInputError('"top_k" must be an integer between 1 and 50');
    }
    topK = args.top_k;
  }
  let kind: SearchArgs['kind'];
  if (args.kind !== undefined) {
    if (typeof args.kind !== 'string' || !(ENTITY_KINDS as readonly string[]).includes(args.kind)) {
      throw new ToolInputError(`"kind" must be one of: ${ENTITY_KINDS.join(', ')}`);
    }
    kind = args.kind as SearchArgs['kind'];
  }
  return { query: args.query, topK, kind };
}

export function validateGetEntityArgs(args: unknown): GetEntityArgs {
  if (!isRecord(args)) throw new ToolInputError('arguments must be an object');
  if (typeof args.id !== 'string' || args.id.length === 0) {
    throw new ToolInputError('"id" must be a non-empty string');
  }
  return { id: args.id };
}

export function validateTraverseArgs(args: unknown): TraverseArgs {
  if (!isRecord(args)) throw new ToolInputError('arguments must be an object');
  if (typeof args.entity_id !== 'string' || args.entity_id.length === 0) {
    throw new ToolInputError('"entity_id" must be a non-empty string');
  }
  let relation: TraverseArgs['relation'];
  if (args.relation !== undefined) {
    if (typeof args.relation !== 'string' || !(RELATION_KINDS as readonly string[]).includes(args.relation)) {
      throw new ToolInputError(`"relation" must be one of: ${RELATION_KINDS.join(', ')}`);
    }
    relation = args.relation as TraverseArgs['relation'];
  }
  let depth = 1;
  if (args.depth !== undefined) {
    if (typeof args.depth !== 'number' || !Number.isInteger(args.depth) || args.depth < 1 || args.depth > 5) {
      throw new ToolInputError('"depth" must be an integer between 1 and 5');
    }
    depth = args.depth;
  }
  return { entityId: args.entity_id, relation, depth };
}

export function validateReindexArgs(args: unknown): ReindexArgs {
  if (args === undefined) return { paths: [] };
  if (!isRecord(args)) throw new ToolInputError('arguments must be an object');
  if (args.paths === undefined) return { paths: [] };
  if (!Array.isArray(args.paths)) throw new ToolInputError('"paths" must be an array of strings');
  const paths: string[] = [];
  for (const p of args.paths) {
    if (typeof p !== 'string') throw new ToolInputError('"paths" entries must be strings');
    paths.push(p);
  }
  return { paths };
}

export function validateStatusArgs(args: unknown): void {
  if (args !== undefined && !isRecord(args)) {
    throw new ToolInputError('arguments must be an object or omitted');
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/validators.test.ts`
Expected: PASS — all tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/validators.ts plugins/newton/tests/validators.test.ts
git commit -m "$(cat <<'EOF'
feat: add per-tool input validators for the knowledge MCP server

One validate-and-type function per tool (search/get_entity/traverse/
reindex/status); config-agnostic, config-driven defaults threaded in
by the caller.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
