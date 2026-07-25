import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mergeHooks, runHooks } from '../scripts/lib/hook-runner.ts';
import { defaultConfig } from '../scripts/lib/config.ts';
import { main } from '../scripts/run-hooks.ts';
import type { NewtonConfig } from '../scripts/lib/config.ts';
import type { OverviewFrontmatter, PhaseHooks } from '../scripts/lib/types.ts';

const EMPTY: PhaseHooks = { before_plan: [], after_plan: [], before_work: [], after_work: [] };

function overview(hooks: Partial<PhaseHooks> = {}): OverviewFrontmatter {
  return { plan: 'fixture', created: '2026-07-19', status: 'ready', tasks: 1, hooks: { ...EMPTY, ...hooks }, prerequisites: [] };
}
function config(hooks: Partial<PhaseHooks> = {}): NewtonConfig {
  return { ...defaultConfig(), hooks: { ...EMPTY, ...hooks } };
}

test('mergeHooks orders global hooks before plan hooks and splits "uses" into kind/target', () => {
  const cfg = config({ before_plan: [{ uses: 'script:printf g', continue_on_error: false }] });
  const ov = overview({ before_plan: [{ uses: 'skill:newton:report', continue_on_error: false }] });
  assert.deepEqual(mergeHooks('before_plan', cfg, ov), [
    { uses: 'script:printf g', tier: 'global', kind: 'script', target: 'printf g', continue_on_error: false },
    { uses: 'skill:newton:report', tier: 'plan', kind: 'skill', target: 'newton:report', continue_on_error: false },
  ]);
});

test('runHooks executes a real passing script: entry and captures stdout/exit code', () => {
  const cfg = config({ before_work: [{ uses: 'script:printf started', continue_on_error: false }] });
  const result = runHooks('before_work', cfg, overview(), process.cwd());
  assert.equal(result.aborted, false);
  assert.deepEqual(result.results, [
    { uses: 'script:printf started', tier: 'global', kind: 'script', executed: true, exitCode: 0, stdout: 'started', stderr: '' },
  ]);
});

test('runHooks aborts a before_* point on the first failing script: entry, skipping later entries', () => {
  const cfg = config({ before_plan: [
    { uses: 'script:exit 3', continue_on_error: false },
    { uses: 'script:printf never', continue_on_error: false },
  ] });
  const result = runHooks('before_plan', cfg, overview(), process.cwd());
  assert.equal(result.aborted, true);
  assert.deepEqual(result.abortedAt, { uses: 'script:exit 3', tier: 'global', exitCode: 3 });
  assert.equal(result.results.length, 1);
});

test('runHooks never aborts an after_* point even when a script: entry fails', () => {
  const cfg = config({ after_plan: [{ uses: 'script:exit 5', continue_on_error: false }] });
  const result = runHooks('after_plan', cfg, overview(), process.cwd());
  assert.equal(result.aborted, false);
  assert.equal(result.results[0].exitCode, 5);
});

test('runHooks returns skill: entries unexecuted, in merged order, without gating', () => {
  const cfg = config({ before_work: [{ uses: 'skill:newton:pre-check', continue_on_error: false }] });
  const ov = overview({ before_work: [{ uses: 'script:printf ok', continue_on_error: false }] });
  const result = runHooks('before_work', cfg, ov, process.cwd());
  assert.deepEqual(result.results.map((r) => [r.tier, r.kind, r.executed]), [
    ['global', 'skill', false], ['plan', 'script', true],
  ]);
});

function fixtureRoot(hooksJson: object, overviewHooksYaml: string): { root: string; planDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'newton-run-hooks-'));
  mkdirSync(join(root, '.newton'), { recursive: true });
  writeFileSync(join(root, '.newton', 'config.json'), JSON.stringify({ hooks: hooksJson }));
  const planDir = join(root, 'plan');
  mkdirSync(planDir, { recursive: true });
  writeFileSync(join(planDir, '000-overview.md'),
    `---\nplan: fixture\ncreated: 2026-07-19\nstatus: ready\ntasks: 1\n${overviewHooksYaml}prerequisites: []\n---\n\n# Fixture\n`);
  return { root, planDir };
}

function capture(stream: 'stdout' | 'stderr', fn: () => number): { code: number; text: string } {
  let text = '';
  const orig = process[stream].write.bind(process[stream]);
  process[stream].write = ((chunk: string) => { text += chunk; return true; }) as typeof orig;
  try { return { code: fn(), text }; } finally { process[stream].write = orig; }
}

test('run-hooks CLI merges global config.json hooks before plan overview hooks and exits 0', () => {
  const { root, planDir } = fixtureRoot(
    { before_plan: [{ uses: 'script:printf global-say', continue_on_error: false }], after_plan: [], before_work: [], after_work: [] },
    'hooks:\n  before_plan:\n    - uses: script:printf plan-say\n',
  );
  const { code, text } = capture('stdout', () => main([planDir, 'before_plan', '--root', root]));
  assert.equal(code, 0);
  const result = JSON.parse(text);
  assert.deepEqual(result.results.map((r: { tier: string; stdout: string }) => [r.tier, r.stdout]), [
    ['global', 'global-say'], ['plan', 'plan-say'],
  ]);
});

test('run-hooks CLI exits 1 and names the failing hook when a before_* script fails', () => {
  const { planDir, root } = fixtureRoot(
    { before_plan: [{ uses: 'script:exit 9', continue_on_error: false }], after_plan: [], before_work: [], after_work: [] }, '',
  );
  const { code, text } = capture('stderr', () => main([planDir, 'before_plan', '--root', root]));
  assert.equal(code, 1);
  assert.match(text, /before_plan aborted — global hook "script:exit 9" exited 9/);
});

test('run-hooks CLI rejects missing arguments with usage and exit 2', () => {
  assert.equal(main(['some-dir']), 2);
});
