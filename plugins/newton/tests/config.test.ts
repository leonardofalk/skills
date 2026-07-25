import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultConfig, loadConfig, mergeConfig, ConfigError } from '../scripts/lib/config.ts';

function writeConfig(root: string, json: string): void {
  mkdirSync(join(root, '.newton'), { recursive: true });
  writeFileSync(join(root, '.newton', 'config.json'), json);
}

test('defaultConfig returns the documented defaults as a fresh object', () => {
  const a = defaultConfig();
  assert.deepEqual(a, {
    plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 },
    work: { commit_per_task: true },
    context_monitor: { warn_at: 0.5 },
    hooks: { before_plan: [], after_plan: [], before_work: [], after_work: [] },
    knowledge: {
      include: ['**/*'],
      exclude: ['node_modules/**', '.git/**', '.newton/tmp/**', '.newton/db/**', 'dist/**', 'build/**'],
      chunk_lines: 60,
      chunk_overlap: 10,
      default_top_k: 8,
      auto_recall: 'phase',
    },
  });
  assert.notEqual(a, defaultConfig());
  assert.notEqual(a.knowledge.exclude, defaultConfig().knowledge.exclude);
  assert.notEqual(a.hooks.before_plan, defaultConfig().hooks.before_plan);
});

test('loadConfig falls back to defaults when .newton/config.json is absent', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-cfg-'));
  assert.deepEqual(loadConfig(root), defaultConfig());
});

test('loadConfig merges a partial file over defaults', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-cfg-'));
  writeConfig(root, JSON.stringify({ plan: { task_size: { warn_kb: 8 } } }));
  const cfg = loadConfig(root);
  assert.equal(cfg.plan.task_size.warn_kb, 8);
  assert.equal(cfg.plan.task_size.fail_kb, 32);
  assert.equal(cfg.work.commit_per_task, true);
  assert.deepEqual(cfg.knowledge, defaultConfig().knowledge);
  assert.deepEqual(cfg.hooks, defaultConfig().hooks);
});

test('mergeConfig accepts a full valid map', () => {
  const cfg = mergeConfig({
    plan: { task_size: { warn_kb: 4, fail_kb: 8 }, rewrite_attempts: 1 },
    work: { commit_per_task: false },
    context_monitor: { warn_at: 0.8 },
    hooks: {
      before_plan: [{ uses: 'script:.newton/tmp/scripts/x/check.ts', continue_on_error: false, check: 'x is valid' }],
      after_plan: [{ uses: 'skill:report' }],
      before_work: [],
      after_work: [],
    },
    knowledge: {
      include: ['src/**', 'docs/**'],
      exclude: ['node_modules/**'],
      chunk_lines: 40,
      chunk_overlap: 5,
      default_top_k: 12,
      auto_recall: 'off',
    },
  });
  assert.equal(cfg.plan.rewrite_attempts, 1);
  assert.equal(cfg.work.commit_per_task, false);
  assert.equal(cfg.context_monitor.warn_at, 0.8);
  assert.deepEqual(cfg.hooks.before_plan, [
    { uses: 'script:.newton/tmp/scripts/x/check.ts', continue_on_error: false, check: 'x is valid' },
  ]);
  assert.deepEqual(cfg.hooks.after_plan, [{ uses: 'skill:report', continue_on_error: false }]);
  assert.deepEqual(cfg.knowledge, {
    include: ['src/**', 'docs/**'],
    exclude: ['node_modules/**'],
    chunk_lines: 40,
    chunk_overlap: 5,
    default_top_k: 12,
    auto_recall: 'off',
  });
});

test('mergeConfig merges a partial knowledge section over defaults', () => {
  const cfg = mergeConfig({ knowledge: { chunk_lines: 100 } });
  assert.equal(cfg.knowledge.chunk_lines, 100);
  assert.equal(cfg.knowledge.chunk_overlap, 10);
  assert.deepEqual(cfg.knowledge.include, ['**/*']);
  assert.equal(cfg.knowledge.auto_recall, 'phase');
});

test('mergeConfig merges a partial hooks section over defaults', () => {
  const cfg = mergeConfig({ hooks: { before_work: [{ uses: 'skill:recall' }] } });
  assert.deepEqual(cfg.hooks.before_work, [{ uses: 'skill:recall', continue_on_error: false }]);
  assert.deepEqual(cfg.hooks.before_plan, []);
  assert.deepEqual(cfg.hooks.after_plan, []);
  assert.deepEqual(cfg.hooks.after_work, []);
});

const badCases: Array<[string, object, RegExp]> = [
  ['unknown top key', { wat: 1 }, /unknown key "wat"/],
  ['unknown nested key', { plan: { wat: 1 } }, /plan: unknown key "wat"/],
  ['unknown task_size key', { plan: { task_size: { kb: 1 } } }, /task_size: unknown key "kb"/],
  ['non-number warn_kb', { plan: { task_size: { warn_kb: 'big' } } }, /warn_kb must be a positive number/],
  ['warn above fail', { plan: { task_size: { warn_kb: 64 } } }, /warn_kb .* must not exceed fail_kb/],
  ['bad rewrite_attempts', { plan: { rewrite_attempts: 0 } }, /rewrite_attempts must be a positive integer/],
  ['bad commit_per_task', { work: { commit_per_task: 'yes' } }, /commit_per_task must be a boolean/],
  ['warn_at zero', { context_monitor: { warn_at: 0 } }, /warn_at must be a number in \(0, 1\]/],
  ['warn_at above one', { context_monitor: { warn_at: 1.5 } }, /warn_at must be a number in \(0, 1\]/],
  ['non-map section', { work: 3 }, /work must be a map/],
  ['unknown knowledge key', { knowledge: { wat: 1 } }, /knowledge: unknown key "wat"/],
  ['non-map knowledge', { knowledge: 3 }, /knowledge must be a map/],
  ['include not array', { knowledge: { include: 'x' } }, /knowledge\.include must be an array of strings/],
  ['include entry not string', { knowledge: { include: [1] } }, /knowledge\.include entries must be strings/],
  ['include empty', { knowledge: { include: [] } }, /knowledge\.include must not be empty/],
  ['exclude entry not string', { knowledge: { exclude: [1] } }, /knowledge\.exclude entries must be strings/],
  ['chunk_lines not positive integer', { knowledge: { chunk_lines: 0 } }, /knowledge\.chunk_lines must be a positive integer/],
  ['chunk_overlap not less than chunk_lines', { knowledge: { chunk_lines: 10, chunk_overlap: 10 } }, /chunk_overlap \(10\) must be less than knowledge\.chunk_lines \(10\)/],
  ['default_top_k not positive integer', { knowledge: { default_top_k: -1 } }, /knowledge\.default_top_k must be a positive integer/],
  ['auto_recall invalid', { knowledge: { auto_recall: 'always' } }, /knowledge\.auto_recall must be one of: phase, prompt, off/],
  ['non-map hooks', { hooks: 3 }, /hooks must be a map/],
  ['unknown hooks key', { hooks: { wat: [] } }, /hooks: unknown key "wat"/],
  ['hooks point not array', { hooks: { before_plan: {} } }, /hooks\.before_plan must be an array/],
  ['hook entry not map', { hooks: { before_plan: [1] } }, /hooks\.before_plan entries must be maps with a "uses" key/],
  ['hook entry unknown key', { hooks: { before_plan: [{ uses: 'skill:x', wat: 1 }] } }, /hooks\.before_plan: unknown key "wat"/],
  ['hook entry bad uses', { hooks: { before_plan: [{ uses: 'x' }] } }, /hooks\.before_plan: "uses" must match skill:<name> or script:<path>/],
  ['hook entry bad continue_on_error', { hooks: { before_plan: [{ uses: 'skill:x', continue_on_error: 'yes' }] } }, /hooks\.before_plan: "continue_on_error" must be a boolean/],
  ['hook entry bad check', { hooks: { before_plan: [{ uses: 'skill:x', check: 1 }] } }, /hooks\.before_plan: "check" must be a string/],
];
for (const [name, data, re] of badCases) {
  test(`mergeConfig rejects ${name}`, () => {
    assert.throws(() => mergeConfig(data as never), (e: unknown) => e instanceof ConfigError && re.test((e as Error).message));
  });
}

test('loadConfig surfaces JSON syntax errors as ConfigError', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-cfg-'));
  writeConfig(root, '{ bad json');
  assert.throws(() => loadConfig(root), ConfigError);
});

test('loadConfig rejects a non-object top-level JSON value', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-cfg-'));
  writeConfig(root, '[]');
  assert.throws(() => loadConfig(root), (e: unknown) => e instanceof ConfigError && /root must be a map/.test((e as Error).message));
});
