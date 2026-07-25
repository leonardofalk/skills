import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatDigest, runSessionStart } from '../scripts/session-start.ts';
import type { ReindexSummary } from '../scripts/lib/indexer.ts';

test('formatDigest summarizes counts, with a skipped line only when something was skipped', () => {
  const empty: ReindexSummary = { scanned: 0, added: 0, updated: 0, unchanged: 0, removed: 0, skipped: [] };
  assert.equal(formatDigest(empty), 'newton: reindexed 0 file(s) — 0 added, 0 updated, 0 unchanged, 0 removed.');

  const withSkips: ReindexSummary = { scanned: 5, added: 2, updated: 1, unchanged: 2, removed: 0, skipped: [{ path: 'big.bin', reason: 'binary' }] };
  assert.equal(
    formatDigest(withSkips),
    'newton: reindexed 5 file(s) — 2 added, 1 updated, 2 unchanged, 0 removed.\nnewton: skipped big.bin — binary',
  );
});

test('runSessionStart reindexes normally, and never throws when config.json is malformed', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-session-start-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n');
  assert.equal(runSessionStart(root), 'newton: reindexed 1 file(s) — 1 added, 0 updated, 0 unchanged, 0 removed.');

  const badRoot = mkdtempSync(join(tmpdir(), 'newton-session-start-'));
  mkdirSync(join(badRoot, '.newton'), { recursive: true });
  writeFileSync(join(badRoot, '.newton', 'config.json'), '{ not valid json');
  assert.doesNotThrow(() => runSessionStart(badRoot));
  assert.match(runSessionStart(badRoot), /^newton: session-start reindex failed, index left as-is \(/);
});

const CLI = new URL('../scripts/session-start.ts', import.meta.url).pathname;

test('CLI always exits 0 (real subprocess) and prints a digest, valid payload or not', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-session-start-cli-'));
  writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n');
  for (const input of [JSON.stringify({ cwd: root }), '', 'not json', '{}']) {
    const stdout = execFileSync(process.execPath, [CLI], { encoding: 'utf8', input }); // throws on non-zero exit
    assert.match(stdout, /^newton: reindexed \d+ file\(s\)/);
  }
});
