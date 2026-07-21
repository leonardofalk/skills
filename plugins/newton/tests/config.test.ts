import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultConfig, loadConfig, mergeConfig, ConfigError } from '../scripts/lib/config.ts';

test('defaultConfig returns the documented defaults as a fresh object', () => {
  const a = defaultConfig();
  assert.deepEqual(a, {
    plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 },
    work: { commit_per_task: true },
    context_monitor: { warn_at: 0.5 },
    knowledge: {
      roots: ['.'],
      exclude_dirs: ['node_modules', '.git', '.newton', 'dist', 'build'],
      chunk_lines: 60,
      chunk_overlap: 10,
      default_top_k: 8,
    },
  });
  assert.notEqual(a, defaultConfig()); // no shared mutable singleton
  assert.notEqual(a.knowledge.exclude_dirs, defaultConfig().knowledge.exclude_dirs);
});

test('loadConfig falls back to defaults when newton.yml is absent', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-cfg-'));
  assert.deepEqual(loadConfig(root), defaultConfig());
});

test('loadConfig merges a partial file over defaults', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-cfg-'));
  writeFileSync(join(root, 'newton.yml'), 'plan:\n  task_size:\n    warn_kb: 8\n');
  const cfg = loadConfig(root);
  assert.equal(cfg.plan.task_size.warn_kb, 8);
  assert.equal(cfg.plan.task_size.fail_kb, 32); // untouched default
  assert.equal(cfg.work.commit_per_task, true);
  assert.deepEqual(cfg.knowledge, defaultConfig().knowledge); // untouched section
});

test('mergeConfig accepts a full valid map', () => {
  const cfg = mergeConfig({
    plan: { task_size: { warn_kb: 4, fail_kb: 8 }, rewrite_attempts: 1 },
    work: { commit_per_task: false },
    context_monitor: { warn_at: 0.8 },
    knowledge: {
      roots: ['.', 'docs'],
      exclude_dirs: ['node_modules'],
      chunk_lines: 40,
      chunk_overlap: 5,
      default_top_k: 12,
    },
  });
  assert.equal(cfg.plan.rewrite_attempts, 1);
  assert.equal(cfg.work.commit_per_task, false);
  assert.equal(cfg.context_monitor.warn_at, 0.8);
  assert.deepEqual(cfg.knowledge, {
    roots: ['.', 'docs'],
    exclude_dirs: ['node_modules'],
    chunk_lines: 40,
    chunk_overlap: 5,
    default_top_k: 12,
  });
});

test('mergeConfig merges a partial knowledge section over defaults', () => {
  const cfg = mergeConfig({ knowledge: { chunk_lines: 100 } });
  assert.equal(cfg.knowledge.chunk_lines, 100);
  assert.equal(cfg.knowledge.chunk_overlap, 10); // untouched default
  assert.deepEqual(cfg.knowledge.roots, ['.']);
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
  ['roots not array', { knowledge: { roots: 'x' } }, /knowledge\.roots must be an array of strings/],
  ['roots empty', { knowledge: { roots: [] } }, /knowledge\.roots must not be empty/],
  ['exclude_dirs entry not string', { knowledge: { exclude_dirs: [1] } }, /knowledge\.exclude_dirs entries must be strings/],
  ['chunk_lines not positive integer', { knowledge: { chunk_lines: 0 } }, /knowledge\.chunk_lines must be a positive integer/],
  ['chunk_overlap not less than chunk_lines', { knowledge: { chunk_lines: 10, chunk_overlap: 10 } }, /chunk_overlap \(10\) must be less than knowledge\.chunk_lines \(10\)/],
  ['default_top_k not positive integer', { knowledge: { default_top_k: -1 } }, /knowledge\.default_top_k must be a positive integer/],
];
for (const [name, data, re] of badCases) {
  test(`mergeConfig rejects ${name}`, () => {
    assert.throws(() => mergeConfig(data as never), (e: unknown) => e instanceof ConfigError && re.test((e as Error).message));
  });
}

test('loadConfig surfaces YAML syntax errors as ConfigError', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-cfg-'));
  writeFileSync(join(root, 'newton.yml'), 'plan:\n\tbad: 1\n');
  assert.throws(() => loadConfig(root), ConfigError);
});
