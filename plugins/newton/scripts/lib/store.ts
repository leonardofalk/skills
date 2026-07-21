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
