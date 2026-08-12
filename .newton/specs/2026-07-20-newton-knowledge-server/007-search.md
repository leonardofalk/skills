---
task: 7
slug: search
requires: [2]
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/lib/search.ts
  - plugins/newton/tests/search.test.ts
---

# Task Seven — FTS5 BM25 search wrapper

Read `000-overview.md` first (Decision 1, tool surface). Requires
Task 2 (`store.ts`). Wraps the `chunks` FTS5 virtual table:
`bm25()` in SQLite FTS5 ranks **ascending** — smaller (more negative)
is a better match, confirmed on this machine (`ORDER BY score ASC`).
`kind` filtering uses `entity_id LIKE '<kind>:%'` since chunk rows
don't carry a separate kind column — the id prefix already encodes it
(Decision 6's entity id scheme).

**Grounded on this machine:** a malformed FTS5 `MATCH` query (e.g. an
unterminated quote) throws a plain `Error` from the driver — caught
here and re-thrown as `SearchQueryError` so it reads clearly wherever
it surfaces (ultimately as an `isError: true` tool result, per the
MCP tool-error convention in task 3).

**Interfaces (produced):**

```ts
export interface SearchHit {
  entityId: string;
  path: string;
  startLine: number;
  endLine: number;
  snippet: string;
  score: number;
}
export class SearchQueryError extends Error {}
export function searchChunks(
  store: import('./store.ts').Store,
  query: string,
  topK: number,
  kind?: 'file' | 'plan' | 'task',
): SearchHit[];
```

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/search.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, replaceChunks, fileEntityId, planEntityId, taskEntityId } from '../scripts/lib/store.ts';
import { searchChunks, SearchQueryError } from '../scripts/lib/search.ts';

function seededStore() {
  const dir = mkdtempSync(join(tmpdir(), 'newton-search-'));
  const store = openStore(join(dir, 'knowledge.db'));
  replaceChunks(store, 'src/a.ts', [
    { entityId: fileEntityId('src/a.ts'), path: 'src/a.ts', startLine: 1, endLine: 5, content: 'hybrid retrieval augments generation' },
  ]);
  replaceChunks(store, '.ai/specs/demo/000-overview.md', [
    { entityId: planEntityId('demo'), path: '.ai/specs/demo/000-overview.md', startLine: 1, endLine: 10, content: 'the plan describes retrieval augmented generation for newton' },
  ]);
  replaceChunks(store, '.ai/specs/demo/001-first.md', [
    { entityId: taskEntityId('demo', 1), path: '.ai/specs/demo/001-first.md', startLine: 1, endLine: 3, content: 'unrelated bootstrapping content' },
  ]);
  return store;
}

test('searchChunks finds a matching term and returns a bracketed snippet', () => {
  const store = seededStore();
  const hits = searchChunks(store, 'retrieval', 10);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.snippet.includes('[retrieval]')));
  store.close();
});

test('searchChunks orders results best-match-first (ascending bm25 score)', () => {
  const store = seededStore();
  const hits = searchChunks(store, 'retrieval augmented generation', 10);
  assert.ok(hits.length >= 1);
  for (let i = 1; i < hits.length; i++) {
    assert.ok(hits[i - 1].score <= hits[i].score);
  }
  store.close();
});

test('searchChunks respects topK', () => {
  const store = seededStore();
  const hits = searchChunks(store, 'retrieval', 1);
  assert.equal(hits.length, 1);
  store.close();
});

test('searchChunks filters by kind using the entity id prefix', () => {
  const store = seededStore();
  const planOnly = searchChunks(store, 'retrieval', 10, 'plan');
  assert.equal(planOnly.length, 1);
  assert.equal(planOnly[0].entityId, 'plan:demo');

  const fileOnly = searchChunks(store, 'retrieval', 10, 'file');
  assert.equal(fileOnly.length, 1);
  assert.equal(fileOnly[0].entityId, 'file:src/a.ts');
  store.close();
});

test('searchChunks returns an empty array when nothing matches', () => {
  const store = seededStore();
  assert.deepEqual(searchChunks(store, 'zzzznomatch', 10), []);
  store.close();
});

test('searchChunks wraps a malformed FTS5 query as SearchQueryError', () => {
  const store = seededStore();
  assert.throws(() => searchChunks(store, '"unterminated', 10), SearchQueryError);
  store.close();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/search.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/search.ts`**

```ts
import type { Store } from './store.ts';

export interface SearchHit {
  entityId: string;
  path: string;
  startLine: number;
  endLine: number;
  snippet: string;
  score: number;
}

export class SearchQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SearchQueryError';
  }
}

function toHit(row: Record<string, unknown>): SearchHit {
  return {
    entityId: row.entity_id as string,
    path: row.path as string,
    startLine: row.start_line as number,
    endLine: row.end_line as number,
    snippet: row.snip as string,
    score: row.score as number,
  };
}

export function searchChunks(
  store: Store,
  query: string,
  topK: number,
  kind?: 'file' | 'plan' | 'task',
): SearchHit[] {
  const columns = `entity_id, path, start_line, end_line,
    snippet(chunks, 4, '[', ']', '...', 12) AS snip,
    bm25(chunks) AS score`;
  try {
    const rows = kind === undefined
      ? store.db.prepare(`SELECT ${columns} FROM chunks WHERE chunks MATCH ? ORDER BY score ASC LIMIT ?`).all(query, topK)
      : store.db.prepare(`SELECT ${columns} FROM chunks WHERE chunks MATCH ? AND entity_id LIKE ? ORDER BY score ASC LIMIT ?`)
          .all(query, `${kind}:%`, topK);
    return (rows as Array<Record<string, unknown>>).map(toHit);
  } catch (e) {
    throw new SearchQueryError(`search query failed: ${(e as Error).message}`);
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/search.test.ts`
Expected: PASS — all tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/search.ts plugins/newton/tests/search.test.ts
git commit -m "$(cat <<'EOF'
feat: add FTS5 BM25 search wrapper with kind filtering

Ascending bm25 ranking, entity-id-prefix kind filter, malformed
queries surfaced as SearchQueryError instead of a raw driver error.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
