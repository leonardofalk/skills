import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, utimesSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultConfig } from '../scripts/lib/config.ts';
import { openStore, getEntity, getRelations, countEntities, countChunks, getMeta, getFile, planEntityId, taskEntityId, fileEntityId } from '../scripts/lib/store.ts';
import { reindex } from '../scripts/lib/indexer.ts';

function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'newton-index-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n'.repeat(5));
  mkdirSync(join(root, 'node_modules', 'dep'), { recursive: true });
  writeFileSync(join(root, 'node_modules', 'dep', 'index.js'), 'module.exports = 1;\n');
  writeFileSync(join(root, 'src', 'image.bin'), Buffer.from([0x00, 0x01, 0x02, 0x00]));
  writeFileSync(join(root, 'src', 'huge.txt'), 'x'.repeat(1_000_001));

  mkdirSync(join(root, '.newton', 'specs', '2026-01-01-demo'), { recursive: true });
  writeFileSync(
    join(root, '.newton', 'specs', '2026-01-01-demo', '000-overview.md'),
    '---\nplan: demo\ncreated: 2026-01-01\nstatus: approved\ntasks: 1\n---\n\n# Demo\n\nSome overview prose.\n',
  );
  writeFileSync(
    join(root, '.newton', 'specs', '2026-01-01-demo', '001-first.md'),
    '---\ntask: 1\nslug: first\nrequires: []\nstatus: pending\nfiles:\n  - src/a.ts\n---\n\n# One\n\nbody text\n',
  );

  mkdirSync(join(root, '.newton', 'specs', '2026-01-01-broken'), { recursive: true });
  writeFileSync(
    join(root, '.newton', 'specs', '2026-01-01-broken', '000-overview.md'),
    '---\nplan: broken\ncreated: 2026-01-01\nstatus: approved\ntasks: 1\n---\n\n# Broken\n',
  );
  writeFileSync(
    join(root, '.newton', 'specs', '2026-01-01-broken', '001-oops.md'),
    '---\ntask: 1\nslug: wrong-name\nrequires: []\nstatus: pending\nfiles:\n  - a.ts\n---\n\nfilename does not match slug\n',
  );

  return root;
}

test('reindex classifies, chunks, skips, and links a fixture tree', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  const summary = reindex(store, root, defaultConfig().knowledge);

  assert.equal(summary.skipped.some((s) => s.path === 'src/image.bin' && s.reason === 'binary file'), true);
  assert.equal(summary.skipped.some((s) => s.path === 'src/huge.txt' && /exceeds/.test(s.reason)), true);
  assert.equal(summary.skipped.some((s) => s.path.includes('2026-01-01-broken')), true);

  // node_modules was excluded entirely
  assert.equal(summary.scanned < 20, true);
  const counts = countEntities(store);
  assert.equal(counts.plan, 1); // only the valid plan dir produced structured entities
  assert.equal(counts.task, 1);
  assert.equal(counts.file >= 2, true); // src/a.ts, plus the broken dir's files as plain fallback

  assert.notEqual(getEntity(store, planEntityId('demo')), undefined);
  assert.notEqual(getEntity(store, taskEntityId('demo', 1)), undefined);
  assert.deepEqual(getRelations(store, planEntityId('demo'), 'has_task'), [
    { src: 'plan:demo', relation: 'has_task', dst: 'task:demo:1' },
  ]);
  assert.deepEqual(getRelations(store, taskEntityId('demo', 1), 'touches'), [
    { src: 'task:demo:1', relation: 'touches', dst: 'file:src/a.ts' },
  ]);
  assert.notEqual(getEntity(store, fileEntityId('src/a.ts')), undefined);
  assert.equal(countChunks(store) > 0, true);

  store.close();
});

test('a second reindex with no filesystem changes touches zero new/updated rows', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  reindex(store, root, defaultConfig().knowledge);
  const chunksAfterFirst = countChunks(store);

  const second = reindex(store, root, defaultConfig().knowledge);

  assert.equal(second.added, 0);
  assert.equal(second.updated, 0);
  assert.equal(second.removed, 0);
  assert.equal(countChunks(store), chunksAfterFirst); // spec-derived chunks untouched too
  store.close();
});

test('reindex records a last_indexed_at timestamp on every run, including no-op runs', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  reindex(store, root, defaultConfig().knowledge);
  const first = getMeta(store, 'last_indexed_at');
  assert.notEqual(first, undefined);
  assert.ok(!Number.isNaN(Date.parse(first as string)));

  reindex(store, root, defaultConfig().knowledge); // no filesystem changes
  const second = getMeta(store, 'last_indexed_at');
  assert.notEqual(second, undefined);
  store.close();
});

test('editing one file only re-chunks that file, not its untouched siblings', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  reindex(store, root, defaultConfig().knowledge);

  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 2; // changed\n'.repeat(5));
  const future = new Date(Date.now() + 5000);
  utimesSync(join(root, 'src', 'a.ts'), future, future);

  const summary = reindex(store, root, defaultConfig().knowledge);
  assert.equal(summary.updated, 1);
  assert.equal(summary.added, 0);
  store.close();
});

test('deleting a file removes its file row, chunks, and entity on the next full reindex', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  reindex(store, root, defaultConfig().knowledge);
  assert.notEqual(getEntity(store, fileEntityId('src/a.ts')), undefined);

  rmSync(join(root, 'src', 'a.ts'));
  const summary = reindex(store, root, defaultConfig().knowledge);

  assert.equal(summary.removed >= 1, true);
  assert.equal(getEntity(store, fileEntityId('src/a.ts')), undefined);
  store.close();
});

test('reindex with an explicit onlyPaths list does not sweep for deletions elsewhere', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  reindex(store, root, defaultConfig().knowledge);

  rmSync(join(root, 'src', 'image.bin'));
  const summary = reindex(store, root, defaultConfig().knowledge, ['src/a.ts']);

  assert.equal(summary.removed, 0); // targeted reindex never sweeps
  assert.equal(summary.scanned, 1);
  store.close();
});

test('excluding **/*.md still parses .newton/specs plans into plan:/task: entities (decision 11 exemption)', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  const base = defaultConfig().knowledge;
  const knowledge = { ...base, exclude: [...base.exclude, '**/*.md'] };

  reindex(store, root, knowledge);

  assert.notEqual(getEntity(store, planEntityId('demo')), undefined);
  assert.notEqual(getEntity(store, taskEntityId('demo', 1)), undefined);
  assert.deepEqual(getRelations(store, planEntityId('demo'), 'has_task'), [
    { src: 'plan:demo', relation: 'has_task', dst: 'task:demo:1' },
  ]);
  store.close();
});

test('a plain file matched by exclude is never chunked or entity-tracked', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  const base = defaultConfig().knowledge;
  const knowledge = { ...base, exclude: [...base.exclude, 'src/a.ts'] };

  reindex(store, root, knowledge);

  assert.equal(getFile(store, 'src/a.ts'), undefined);
  assert.equal(getEntity(store, fileEntityId('src/a.ts')), undefined);
  store.close();
});
