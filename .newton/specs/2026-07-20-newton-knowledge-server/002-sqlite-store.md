---
task: 2
slug: sqlite-store
requires: []
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/scripts/lib/store.ts
  - plugins/newton/tests/store.test.ts
---

# Task Two — SQLite store: schema, CRUD, FTS5

Read `000-overview.md` first (SQLite schema, Decisions 1/12/14).

**Grounded on this machine:** Node v24.10.0 runs `node:sqlite`'s
`DatabaseSync` with FTS5 virtual tables, `snippet()`, `bm25()`, and
`ON CONFLICT` upserts with no experimental flag (only a stderr-only
warning). **`.get()`/`.all()` return null-prototype row objects** —
`assert.deepEqual` (which `node:assert/strict` maps to
`deepStrictEqual`) fails comparing those against plain object
literals. Every read helper below therefore maps rows into an
explicit plain object (also converting `snake_case` columns to
camelCase fields) before returning — never return a raw driver row.

**Interfaces (produced):**

```ts
export type EntityKind = 'file' | 'plan' | 'task';
export type RelationKind = 'has_task' | 'requires' | 'touches';
export interface FileRow { path: string; mtimeMs: number; hash: string; kind: 'spec' | 'source' }
export interface EntityRow { id: string; kind: EntityKind; label: string; path: string | null }
export interface RelationRow { src: string; relation: RelationKind; dst: string }
export interface ChunkInput { entityId: string; path: string; startLine: number; endLine: number; content: string }
export interface Store { readonly db: import('node:sqlite').DatabaseSync; close(): void }

export function openStore(dbPath: string): Store;
export function fileEntityId(path: string): string;   // `file:${path}`
export function planEntityId(slug: string): string;    // `plan:${slug}`
export function taskEntityId(slug: string, task: number): string; // `task:${slug}:${task}`
export function getFile(store: Store, path: string): FileRow | undefined;
export function upsertFile(store: Store, row: FileRow): void;
export function deleteFile(store: Store, path: string): void;
export function listFilePaths(store: Store): string[];
export function replaceChunks(store: Store, path: string, chunks: ChunkInput[]): void;
export function upsertEntity(store: Store, row: EntityRow): void;
export function getEntity(store: Store, id: string): EntityRow | undefined;
export function deletePlanAndTasks(store: Store, slug: string): void;
export function replaceRelationsFrom(store: Store, src: string, relation: RelationKind, dsts: string[]): void;
export function getRelations(store: Store, src: string, relation?: RelationKind): RelationRow[];
export function countEntities(store: Store): Record<EntityKind, number>;
export function countChunks(store: Store): number;
export function getMeta(store: Store, key: string): string | undefined;
export function setMeta(store: Store, key: string, value: string): void;
```

A small `meta` key-value table backs `status()` (task 9) reporting
when the index was last built — `reindex()` (task 5) is the sole
writer of the `last_indexed_at` key.

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/store.test.ts`:

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/store.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` (`store.ts` does not exist yet).

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/store.ts`**

```ts
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type EntityKind = 'file' | 'plan' | 'task';
export type RelationKind = 'has_task' | 'requires' | 'touches';

export interface FileRow { path: string; mtimeMs: number; hash: string; kind: 'spec' | 'source' }
export interface EntityRow { id: string; kind: EntityKind; label: string; path: string | null }
export interface RelationRow { src: string; relation: RelationKind; dst: string }
export interface ChunkInput { entityId: string; path: string; startLine: number; endLine: number; content: string }

export interface Store {
  readonly db: DatabaseSync;
  close(): void;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS files (
  path TEXT PRIMARY KEY,
  mtime_ms INTEGER NOT NULL,
  hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('spec', 'source'))
);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
  entity_id UNINDEXED,
  path UNINDEXED,
  start_line UNINDEXED,
  end_line UNINDEXED,
  content
);
CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('file', 'plan', 'task')),
  label TEXT NOT NULL,
  path TEXT
);
CREATE TABLE IF NOT EXISTS relations (
  src TEXT NOT NULL,
  relation TEXT NOT NULL CHECK (relation IN ('has_task', 'requires', 'touches')),
  dst TEXT NOT NULL,
  PRIMARY KEY (src, relation, dst)
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export function openStore(dbPath: string): Store {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(SCHEMA);
  return { db, close: () => db.close() };
}

export function fileEntityId(path: string): string {
  return `file:${path}`;
}
export function planEntityId(slug: string): string {
  return `plan:${slug}`;
}
export function taskEntityId(slug: string, task: number): string {
  return `task:${slug}:${task}`;
}

function toFileRow(row: Record<string, unknown>): FileRow {
  return { path: row.path as string, mtimeMs: row.mtime_ms as number, hash: row.hash as string, kind: row.kind as FileRow['kind'] };
}
function toEntityRow(row: Record<string, unknown>): EntityRow {
  return { id: row.id as string, kind: row.kind as EntityKind, label: row.label as string, path: (row.path as string | null) ?? null };
}
function toRelationRow(row: Record<string, unknown>): RelationRow {
  return { src: row.src as string, relation: row.relation as RelationKind, dst: row.dst as string };
}

export function getFile(store: Store, path: string): FileRow | undefined {
  const row = store.db.prepare('SELECT path, mtime_ms, hash, kind FROM files WHERE path = ?').get(path);
  return row === undefined ? undefined : toFileRow(row as Record<string, unknown>);
}

export function upsertFile(store: Store, row: FileRow): void {
  store.db.prepare(`
    INSERT INTO files (path, mtime_ms, hash, kind) VALUES (?, ?, ?, ?)
    ON CONFLICT(path) DO UPDATE SET mtime_ms = excluded.mtime_ms, hash = excluded.hash, kind = excluded.kind
  `).run(row.path, row.mtimeMs, row.hash, row.kind);
}

export function listFilePaths(store: Store): string[] {
  return (store.db.prepare('SELECT path FROM files').all() as Array<{ path: string }>).map((r) => r.path);
}

export function deleteFile(store: Store, path: string): void {
  store.db.prepare('DELETE FROM files WHERE path = ?').run(path);
  store.db.prepare('DELETE FROM chunks WHERE path = ?').run(path);
  const id = fileEntityId(path);
  store.db.prepare('DELETE FROM entities WHERE id = ?').run(id);
  store.db.prepare('DELETE FROM relations WHERE src = ? OR dst = ?').run(id, id);
}

export function replaceChunks(store: Store, path: string, chunks: ChunkInput[]): void {
  store.db.prepare('DELETE FROM chunks WHERE path = ?').run(path);
  const insert = store.db.prepare('INSERT INTO chunks (entity_id, path, start_line, end_line, content) VALUES (?, ?, ?, ?, ?)');
  for (const c of chunks) insert.run(c.entityId, c.path, c.startLine, c.endLine, c.content);
}

export function upsertEntity(store: Store, row: EntityRow): void {
  store.db.prepare(`
    INSERT INTO entities (id, kind, label, path) VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, label = excluded.label, path = excluded.path
  `).run(row.id, row.kind, row.label, row.path);
}

export function getEntity(store: Store, id: string): EntityRow | undefined {
  const row = store.db.prepare('SELECT id, kind, label, path FROM entities WHERE id = ?').get(id);
  return row === undefined ? undefined : toEntityRow(row as Record<string, unknown>);
}

export function deletePlanAndTasks(store: Store, slug: string): void {
  const planId = planEntityId(slug);
  const taskRows = store.db.prepare('SELECT id FROM entities WHERE id LIKE ?').all(`task:${slug}:%`) as Array<{ id: string }>;
  const ids = [planId, ...taskRows.map((r) => r.id)];
  const delEntity = store.db.prepare('DELETE FROM entities WHERE id = ?');
  const delRelations = store.db.prepare('DELETE FROM relations WHERE src = ? OR dst = ?');
  const delChunks = store.db.prepare('DELETE FROM chunks WHERE entity_id = ?');
  for (const id of ids) {
    delEntity.run(id);
    delRelations.run(id, id);
    delChunks.run(id);
  }
}

export function replaceRelationsFrom(store: Store, src: string, relation: RelationKind, dsts: string[]): void {
  store.db.prepare('DELETE FROM relations WHERE src = ? AND relation = ?').run(src, relation);
  const insert = store.db.prepare('INSERT OR IGNORE INTO relations (src, relation, dst) VALUES (?, ?, ?)');
  for (const dst of dsts) insert.run(src, relation, dst);
}

export function getRelations(store: Store, src: string, relation?: RelationKind): RelationRow[] {
  const rows = relation === undefined
    ? store.db.prepare('SELECT src, relation, dst FROM relations WHERE src = ?').all(src)
    : store.db.prepare('SELECT src, relation, dst FROM relations WHERE src = ? AND relation = ?').all(src, relation);
  return (rows as Array<Record<string, unknown>>).map(toRelationRow);
}

export function countEntities(store: Store): Record<EntityKind, number> {
  const rows = store.db.prepare('SELECT kind, COUNT(*) AS n FROM entities GROUP BY kind').all() as Array<{ kind: EntityKind; n: number }>;
  const counts: Record<EntityKind, number> = { file: 0, plan: 0, task: 0 };
  for (const { kind, n } of rows) counts[kind] = n;
  return counts;
}

export function countChunks(store: Store): number {
  const row = store.db.prepare('SELECT COUNT(*) AS n FROM chunks').get() as { n: number };
  return row.n;
}

export function getMeta(store: Store, key: string): string | undefined {
  const row = store.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  return row === undefined ? undefined : row.value;
}

export function setMeta(store: Store, key: string, value: string): void {
  store.db.prepare(`
    INSERT INTO meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/store.test.ts`
Expected: PASS — all tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/store.ts plugins/newton/tests/store.test.ts
git commit -m "$(cat <<'EOF'
feat: add SQLite store with FTS5 chunks and knowledge-graph tables

node:sqlite DatabaseSync, schema for files/chunks/entities/relations/
meta, typed CRUD helpers that map null-prototype driver rows to plain
objects before returning.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
