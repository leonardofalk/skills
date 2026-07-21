import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openStore, fileEntityId, planEntityId, taskEntityId,
  getFile, upsertFile, deleteFile, listFilePaths, replaceChunks,
  upsertEntity, getEntity, deletePlanAndTasks,
  replaceRelationsFrom, getRelations, countEntities, countChunks,
  getMeta, setMeta,
} from '../scripts/lib/store.ts';

function freshStore() {
  const dir = mkdtempSync(join(tmpdir(), 'newton-store-'));
  return openStore(join(dir, 'knowledge.db'));
}

test('entity id helpers format ids consistently', () => {
  assert.equal(fileEntityId('a/b.ts'), 'file:a/b.ts');
  assert.equal(planEntityId('my-plan'), 'plan:my-plan');
  assert.equal(taskEntityId('my-plan', 3), 'task:my-plan:3');
});

test('upsertFile then getFile round-trips a plain object', () => {
  const store = freshStore();
  upsertFile(store, { path: 'a.ts', mtimeMs: 111, hash: 'h1', kind: 'source' });
  assert.deepEqual(getFile(store, 'a.ts'), { path: 'a.ts', mtimeMs: 111, hash: 'h1', kind: 'source' });
  store.close();
});

test('upsertFile updates an existing row instead of duplicating', () => {
  const store = freshStore();
  upsertFile(store, { path: 'a.ts', mtimeMs: 111, hash: 'h1', kind: 'source' });
  upsertFile(store, { path: 'a.ts', mtimeMs: 222, hash: 'h2', kind: 'source' });
  assert.deepEqual(getFile(store, 'a.ts'), { path: 'a.ts', mtimeMs: 222, hash: 'h2', kind: 'source' });
  assert.deepEqual(listFilePaths(store), ['a.ts']);
  store.close();
});

test('getFile returns undefined for an unknown path', () => {
  const store = freshStore();
  assert.equal(getFile(store, 'nope.ts'), undefined);
  store.close();
});

test('deleteFile removes the file row, its chunks, entity, and relations', () => {
  const store = freshStore();
  upsertFile(store, { path: 'a.ts', mtimeMs: 1, hash: 'h', kind: 'source' });
  replaceChunks(store, 'a.ts', [{ entityId: fileEntityId('a.ts'), path: 'a.ts', startLine: 1, endLine: 2, content: 'hello' }]);
  upsertEntity(store, { id: fileEntityId('a.ts'), kind: 'file', label: 'a.ts', path: 'a.ts' });
  replaceRelationsFrom(store, taskEntityId('p', 1), 'touches', [fileEntityId('a.ts')]);

  deleteFile(store, 'a.ts');

  assert.equal(getFile(store, 'a.ts'), undefined);
  assert.equal(countChunks(store), 0);
  assert.equal(getEntity(store, fileEntityId('a.ts')), undefined);
  assert.deepEqual(getRelations(store, taskEntityId('p', 1), 'touches'), []);
  store.close();
});

test('replaceChunks replaces prior chunks for the same path', () => {
  const store = freshStore();
  replaceChunks(store, 'a.ts', [{ entityId: fileEntityId('a.ts'), path: 'a.ts', startLine: 1, endLine: 5, content: 'first version' }]);
  assert.equal(countChunks(store), 1);
  replaceChunks(store, 'a.ts', [
    { entityId: fileEntityId('a.ts'), path: 'a.ts', startLine: 1, endLine: 5, content: 'second version part one' },
    { entityId: fileEntityId('a.ts'), path: 'a.ts', startLine: 6, endLine: 10, content: 'second version part two' },
  ]);
  assert.equal(countChunks(store), 2);
  store.close();
});

test('upsertEntity then getEntity round-trips a plain object, including null path', () => {
  const store = freshStore();
  upsertEntity(store, { id: planEntityId('p'), kind: 'plan', label: 'p', path: null });
  assert.deepEqual(getEntity(store, planEntityId('p')), { id: 'plan:p', kind: 'plan', label: 'p', path: null });
  store.close();
});

test('deletePlanAndTasks removes only that plan\'s entities, not a similarly-prefixed plan', () => {
  const store = freshStore();
  upsertEntity(store, { id: planEntityId('demo'), kind: 'plan', label: 'demo', path: null });
  upsertEntity(store, { id: taskEntityId('demo', 1), kind: 'task', label: 'demo:1', path: null });
  upsertEntity(store, { id: planEntityId('demo-2'), kind: 'plan', label: 'demo-2', path: null });
  upsertEntity(store, { id: taskEntityId('demo-2', 1), kind: 'task', label: 'demo-2:1', path: null });

  deletePlanAndTasks(store, 'demo');

  assert.equal(getEntity(store, planEntityId('demo')), undefined);
  assert.equal(getEntity(store, taskEntityId('demo', 1)), undefined);
  assert.notEqual(getEntity(store, planEntityId('demo-2')), undefined);
  assert.notEqual(getEntity(store, taskEntityId('demo-2', 1)), undefined);
  store.close();
});

test('replaceRelationsFrom replaces edges for one (src, relation) pair without touching others', () => {
  const store = freshStore();
  replaceRelationsFrom(store, planEntityId('p'), 'has_task', [taskEntityId('p', 1), taskEntityId('p', 2)]);
  replaceRelationsFrom(store, taskEntityId('p', 2), 'requires', [taskEntityId('p', 1)]);

  assert.deepEqual(getRelations(store, planEntityId('p'), 'has_task'), [
    { src: 'plan:p', relation: 'has_task', dst: 'task:p:1' },
    { src: 'plan:p', relation: 'has_task', dst: 'task:p:2' },
  ]);

  replaceRelationsFrom(store, planEntityId('p'), 'has_task', [taskEntityId('p', 1)]);
  assert.deepEqual(getRelations(store, planEntityId('p'), 'has_task'), [
    { src: 'plan:p', relation: 'has_task', dst: 'task:p:1' },
  ]);
  assert.deepEqual(getRelations(store, taskEntityId('p', 2), 'requires'), [
    { src: 'task:p:2', relation: 'requires', dst: 'task:p:1' },
  ]);
  store.close();
});

test('getRelations without a relation filter returns every edge from that src', () => {
  const store = freshStore();
  replaceRelationsFrom(store, taskEntityId('p', 2), 'requires', [taskEntityId('p', 1)]);
  replaceRelationsFrom(store, taskEntityId('p', 2), 'touches', [fileEntityId('a.ts')]);
  const all = getRelations(store, taskEntityId('p', 2));
  assert.equal(all.length, 2);
  store.close();
});

test('countEntities groups by kind, zero for kinds with no rows', () => {
  const store = freshStore();
  upsertEntity(store, { id: planEntityId('p'), kind: 'plan', label: 'p', path: null });
  upsertEntity(store, { id: taskEntityId('p', 1), kind: 'task', label: 'p:1', path: null });
  upsertEntity(store, { id: taskEntityId('p', 2), kind: 'task', label: 'p:2', path: null });
  assert.deepEqual(countEntities(store), { file: 0, plan: 1, task: 2 });
  store.close();
});

test('getMeta returns undefined for an unset key', () => {
  const store = freshStore();
  assert.equal(getMeta(store, 'last_indexed_at'), undefined);
  store.close();
});

test('setMeta then getMeta round-trips a value, and overwrites on a second call', () => {
  const store = freshStore();
  setMeta(store, 'last_indexed_at', '2026-07-20T00:00:00.000Z');
  assert.equal(getMeta(store, 'last_indexed_at'), '2026-07-20T00:00:00.000Z');
  setMeta(store, 'last_indexed_at', '2026-07-20T01:00:00.000Z');
  assert.equal(getMeta(store, 'last_indexed_at'), '2026-07-20T01:00:00.000Z');
  store.close();
});

test('openStore creates the containing directory if missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'newton-store-'));
  const store = openStore(join(dir, 'nested', 'deeper', 'knowledge.db'));
  upsertFile(store, { path: 'x.ts', mtimeMs: 1, hash: 'h', kind: 'source' });
  assert.deepEqual(getFile(store, 'x.ts'), { path: 'x.ts', mtimeMs: 1, hash: 'h', kind: 'source' });
  store.close();
});
