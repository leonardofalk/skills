---
task: 2
slug: demand-source-contract
requires: [1]
status: done
model: sonnet
effort: medium
skills: []
files:
  - plugins/synapse/scripts/lib/types.ts
  - plugins/synapse/scripts/lib/demand-source.ts
  - plugins/synapse/tests/demand-source.test.ts
---

# Task Two — Demand-source contract

Read `000-overview.md` first — decisions 4-6 fix this task's shape:
demand source v1 is GitHub only with exactly two primitives (a direct
issue reference and a search query — a label query is a `resolveMany`
shorthand, not a third primitive); the `resolveOne`/`resolveMany`
contract itself must stay generic, with no `gh` or other GitHub-specific
code anywhere in this task's files, because tasks 003 and 004 write the
GitHub adapters against it in separate files; and every `ref` string is
scoped to the repo Synapse was invoked in (format `owner/repo#N`, never
a bare issue number, never a different repo).

Task 001 (already merged into this task's `requires`) scaffolded
`plugins/synapse/` with valid Claude/Codex plugin manifests,
`package.json`, and `README.md`. It created no `scripts/` or `tests/`
directories — this task creates both for the first time. The repo-root
`package.json` `test` script already globs `plugins/*/tests/*.test.ts`
with coverage include `plugins/*/scripts/lib/**` (widened generically
during the `lgtm` plan's own task 002) — this task does not touch
`package.json` anywhere, and must not add it to the frontmatter `files`
list.

## Interfaces

`types.ts` holds exactly these two interfaces, verbatim, and no others —
no discriminated unions, no renamed fields, no extra supporting types.
Both are needed as written because tasks 003/004 (the GitHub adapters)
and every later task that consumes a demand item are sized against this
exact shape:

```ts
export interface DemandItem {
  ref: string; // e.g. "owner/repo#123", the stable identifier for the item
  title: string;
  body: string;
  comments: string[];
  url: string;
}

export interface DemandSource {
  resolveOne(ref: string): Promise<DemandItem>;
  resolveMany(query: string): Promise<DemandItem[]>;
}
```

`demand-source.ts` imports both types from `./types.ts` and holds
exactly one runtime export, a type-predicate validator:

```ts
export function isDemandItem(value: unknown): value is DemandItem
```

`demand-source.ts` does **not** implement `DemandSource` — no class, no
factory function, no `gh` calls, nothing GitHub-specific. That is
deliberately out of scope for this task: 003 (`github-issue.ts`) and 004
(`github-query.ts`) are the two adapters that implement `DemandSource`
against this contract, in their own files, dispatched after this task.

A `DemandItem` is always constructed from an external API response (a
GitHub issue or search result), never from data this plugin already
controls internally — so per the repo's own rule to never trust external
data, every field must be checked before anything downstream (seeding
`newton:brainstorm`, building the self-review payload) treats a raw
value as a `DemandItem`. `isDemandItem` checks that all five fields are
present and correctly typed: `ref`, `title`, `body`, `url` as `string`;
`comments` as `string[]` (an empty array is valid — an issue can have
zero comments). It does not enforce non-empty strings or any other
business rule beyond presence and type — GitHub's API already guarantees
non-empty titles/URLs, and adding an untested emptiness constraint here
would be speculative (YAGNI). It is a plain boolean type predicate, not
a throwing aggregate-errors validator like `lgtm`'s `parseAgentResult` —
`DemandItem` is five flat fields with no nested objects, no cross-field
references, and no arrays of records, so the `Issues`/`throwIfAny`
pattern from `plugins/lgtm/scripts/lib/validate-findings.ts` would be
over-engineering for this shape. Because `types.ts` contains only type
declarations and no runtime code, it correctly produces no JavaScript
after Node's type-stripping and is absent from the `node --test`
coverage report — the 95%/95% coverage gate lands entirely on
`demand-source.ts`.

Constraint reminder (matching every other script in this repo): no
TypeScript parameter properties, no enums, `.ts` import specifiers keep
their extension, ESM only. Never mutate an input value or a shared
fixture — build any object copy used for a negative test case fresh,
never by mutating a value another test also reads.

## Steps

- [ ] **Step 1: Write the failing test**

  Create `plugins/synapse/tests/demand-source.test.ts` with exactly this
  content:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { isDemandItem } from '../scripts/lib/demand-source.ts';
  import type { DemandItem } from '../scripts/lib/types.ts';

  const VALID_ITEM: DemandItem = {
    ref: 'owner/repo#123',
    title: 'Add dark mode toggle',
    body: 'Users have asked for a dark mode toggle in settings.',
    comments: ['+1 from the team', 'Can we ship this behind a flag?'],
    url: 'https://github.com/owner/repo/issues/123',
  };

  function withoutField(field: keyof DemandItem): Record<string, unknown> {
    const clone: Record<string, unknown> = { ...VALID_ITEM };
    delete clone[field];
    return clone;
  }

  test('isDemandItem accepts a fully valid DemandItem', () => {
    assert.equal(isDemandItem(VALID_ITEM), true);
  });

  test('isDemandItem accepts an item with zero comments', () => {
    assert.equal(isDemandItem({ ...VALID_ITEM, comments: [] }), true);
  });

  const REQUIRED_FIELDS: Array<keyof DemandItem> = ['ref', 'title', 'body', 'comments', 'url'];
  for (const field of REQUIRED_FIELDS) {
    test(`isDemandItem rejects a DemandItem missing "${field}"`, () => {
      assert.equal(isDemandItem(withoutField(field)), false);
    });
  }

  const WRONG_TYPES: Array<[keyof DemandItem, unknown]> = [
    ['ref', 123],
    ['title', null],
    ['body', ['not', 'a', 'string']],
    ['comments', 'not an array'],
    ['comments', [1, 2, 3]],
    ['url', {}],
  ];
  for (const [field, badValue] of WRONG_TYPES) {
    test(`isDemandItem rejects "${field}" set to ${JSON.stringify(badValue)}`, () => {
      assert.equal(isDemandItem({ ...VALID_ITEM, [field]: badValue }), false);
    });
  }

  const NON_OBJECT_INPUTS: Array<[string, unknown]> = [
    ['null', null],
    ['undefined', undefined],
    ['an array', []],
    ['a string', 'nope'],
    ['a number', 5],
  ];
  for (const [name, input] of NON_OBJECT_INPUTS) {
    test(`isDemandItem rejects ${name} as top-level input`, () => {
      assert.equal(isDemandItem(input), false);
    });
  }
  ```

- [ ] **Step 2: Run the test and confirm it fails**

  Run from the repo root (`/home/leonardo/projects/skills`):

  ```bash
  node --test plugins/synapse/tests/demand-source.test.ts
  ```

  Expected: FAIL before either implementation file exists. Node throws
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../plugins/synapse/scripts/lib/demand-source.ts' imported from
  '.../plugins/synapse/tests/demand-source.test.ts'` and the summary
  reports `tests 1`, `pass 0`, `fail 1` (the whole file fails to load as
  a single failing test, since neither `types.ts` nor
  `demand-source.ts` exists yet).

- [ ] **Step 3: Create `plugins/synapse/scripts/lib/types.ts`**

  Write this exact content (the `Interfaces` block above, unchanged):

  ```ts
  export interface DemandItem {
    ref: string; // e.g. "owner/repo#123", the stable identifier for the item
    title: string;
    body: string;
    comments: string[];
    url: string;
  }

  export interface DemandSource {
    resolveOne(ref: string): Promise<DemandItem>;
    resolveMany(query: string): Promise<DemandItem[]>;
  }
  ```

- [ ] **Step 4: Create `plugins/synapse/scripts/lib/demand-source.ts`**

  Write this exact content:

  ```ts
  import type { DemandItem } from './types.ts';

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
  }

  /**
   * DemandItem is always built from an external API response (a GitHub issue
   * or search result), never from data this plugin already controls, so it is
   * untrusted input at this module's boundary. isDemandItem checks that every
   * field is present and correctly typed before any downstream code treats
   * the value as a DemandItem.
   */
  export function isDemandItem(value: unknown): value is DemandItem {
    if (!isRecord(value)) return false;
    return (
      typeof value.ref === 'string'
      && typeof value.title === 'string'
      && typeof value.body === 'string'
      && isStringArray(value.comments)
      && typeof value.url === 'string'
    );
  }
  ```

- [ ] **Step 5: Run the tests again and confirm they pass, with the coverage gate**

  Run from the repo root:

  ```bash
  node --test --experimental-test-coverage \
    --test-coverage-include='plugins/synapse/scripts/lib/**' \
    --test-coverage-lines=95 --test-coverage-functions=95 \
    plugins/synapse/tests/demand-source.test.ts
  ```

  Expected: PASS — all 18 tests, 0 failures (`tests 18`, `pass 18`,
  `fail 0`), and the coverage report shows
  `plugins/synapse/scripts/lib/demand-source.ts` at 100.00% lines,
  100.00% branches, 100.00% functions. `types.ts` does not appear in the
  coverage table (no runtime code to cover), which is expected and not a
  gate failure — the 95%/95% thresholds are satisfied by
  `demand-source.ts` alone.

  Do not rely on the repo-root `npm run test` script for this
  verification — it already runs every plugin's test suite
  (`plugins/*/tests/*.test.ts`), so a failure there would not tell you
  whether this task's two files are correct in isolation. The scoped
  command above is the one this step's "Expected" result was measured
  against.

- [ ] **Step 6: Hand off files for staging**

  This task's executor does not run git commands. Once Steps 1-5 are
  complete and Step 5's scoped `node --test` run passes with lines and
  functions coverage both ≥ 95% for `plugins/synapse/scripts/lib/**`,
  the orchestrator stages exactly the files listed in this task's
  frontmatter:

  - `plugins/synapse/scripts/lib/types.ts`
  - `plugins/synapse/scripts/lib/demand-source.ts`
  - `plugins/synapse/tests/demand-source.test.ts`
