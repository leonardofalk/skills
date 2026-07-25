import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../scripts/lib/store.ts';
import { reindex } from '../scripts/lib/indexer.ts';
import { defaultConfig } from '../scripts/lib/config.ts';
import { knowledgeDbPath } from '../scripts/lib/paths.ts';
import { extractQuerySeed, formatRecall, runRecall, main } from '../scripts/recall.ts';

function makeFixture(): { root: string; planDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'newton-recall-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(
    join(root, 'src', 'healthz.ts'),
    '// checks database connectivity for the healthz endpoint\nexport function checkDatabaseConnectivity(): boolean {\n  return true;\n}\n',
  );
  const store = openStore(knowledgeDbPath(root));
  reindex(store, root, defaultConfig().knowledge);
  store.close();

  const planDir = join(root, '.newton', 'specs', '2026-07-21-healthz-endpoint');
  mkdirSync(planDir, { recursive: true });
  writeFileSync(
    join(planDir, '000-overview.md'),
    '---\nplan: healthz-endpoint\n---\n\n## Goal\n\nAdd database connectivity checks to a healthz endpoint.\n',
  );
  return { root, planDir };
}

test('extractQuerySeed uses only the Goal section when present, else the first 500 chars', () => {
  const withGoal = '## Goal\n\nAdd database connectivity checks to a healthz endpoint.\n\n' +
    '## Non-Goals\n\nSomething else entirely unrelated to the goal text here.\n';
  const seed = extractQuerySeed(withGoal);
  assert.match(seed, /database/);
  assert.match(seed, /connectivity/);
  assert.doesNotMatch(seed, /unrelated/);

  const noHeading = 'Some plain text about database connectivity without any Goal heading at all here.';
  assert.match(extractQuerySeed(noHeading), /database/);
});

test('formatRecall renders one labeled bullet per hit, or an empty string for zero hits', () => {
  assert.equal(formatRecall('before_plan', []), '');
  const hits = [{ path: 'src/healthz.ts', startLine: 1, endLine: 3, snippet: 'export [checkDatabaseConnectivity]' }] as any;
  assert.equal(
    formatRecall('before_plan', hits),
    'newton: relevant knowledge context (before_plan) —\n- src/healthz.ts:1-3 export [checkDatabaseConnectivity]',
  );
});

test('runRecall: "off" skips entirely; "phase" (default) and "prompt" both recall identically', () => {
  const off = makeFixture();
  writeFileSync(join(off.root, '.newton', 'config.json'), JSON.stringify({ knowledge: { auto_recall: 'off' } }));
  assert.equal(runRecall(off.root, off.planDir, 'before_plan'), '');

  const phase = makeFixture();
  const phaseOutput = runRecall(phase.root, phase.planDir, 'before_plan');
  assert.match(phaseOutput, /^newton: relevant knowledge context \(before_plan\) —/);
  assert.match(phaseOutput, /healthz\.ts/);

  const prompt = makeFixture();
  writeFileSync(join(prompt.root, '.newton', 'config.json'), JSON.stringify({ knowledge: { auto_recall: 'prompt' } }));
  assert.match(runRecall(prompt.root, prompt.planDir, 'before_work'), /healthz\.ts/);
});

test('main returns 1 for missing arguments or an unknown phase point', () => {
  assert.equal(main([]), 1);
  const { planDir } = makeFixture();
  assert.equal(main([planDir, 'before_lunch']), 1);
});

test('main returns 0 when the query seed has no significant words to search with', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-recall-empty-'));
  const planDir = join(root, '.newton', 'specs', 'empty-plan');
  mkdirSync(planDir, { recursive: true });
  writeFileSync(join(planDir, '000-overview.md'), '---\nplan: empty-plan\n---\n\n## Goal\n\nxyz\n');
  assert.equal(main([planDir, 'before_plan', root]), 0);
});
