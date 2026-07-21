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
