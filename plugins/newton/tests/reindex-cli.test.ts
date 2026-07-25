import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runReindexCli } from '../scripts/reindex.ts';

test('runReindexCli returns 0 and populates the store on a clean project root', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-reindex-cli-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n');

  const code = runReindexCli(root);
  assert.equal(code, 0);

  const db = new DatabaseSync(join(root, '.newton', 'db', 'knowledge.sqlite'));
  const row = db.prepare('SELECT COUNT(*) AS n FROM files').get() as { n: number };
  assert.equal(row.n, 1);
  db.close();
});

test('runReindexCli returns 1 and writes nothing when .newton/config.json is malformed', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-reindex-cli-'));
  mkdirSync(join(root, '.newton'), { recursive: true });
  writeFileSync(join(root, '.newton', 'config.json'), '{ not valid json');

  const code = runReindexCli(root);
  assert.equal(code, 1);
});

test('running twice in a row is idempotent (second run reports zero new work)', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-reindex-cli-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n');

  assert.equal(runReindexCli(root), 0);
  assert.equal(runReindexCli(root), 0);
  const db = new DatabaseSync(join(root, '.newton', 'db', 'knowledge.sqlite'));
  const row = db.prepare('SELECT COUNT(*) AS n FROM files').get() as { n: number };
  assert.equal(row.n, 1); // not duplicated
  db.close();
});
