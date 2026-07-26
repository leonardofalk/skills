---
task: 3
slug: config-json
requires: [1, 2]
status: done
files:
  - plugins/newton/scripts/lib/config.ts
  - plugins/newton/tests/config.test.ts
---

# Task Three — Config JSON

Read `000-overview.md` first (Decision 3, Decision 9, Decision 10, the
full `.newton/config.json` defaults block, and Error Handling).

Rewrites `lib/config.ts`'s `loadConfig()` to read `.newton/config.json`
via `JSON.parse` instead of `newton.yml` via `parseYamlLite`.
`yaml-lite.ts` itself is **not** deleted — `frontmatter.ts` and
`plan.ts` still use it for spec frontmatter (Decision 3) — only
`config.ts` drops the import. `CONFIG_FILE = 'newton.yml'` is deleted,
no replacement export.

## Interfaces

```ts
// imports (if task 1's lib/paths.ts export is named differently than
// `configFile`, use that real name here instead — same call shape: a
// function taking `projectRoot: string`, returning the absolute path
// to `.newton/config.json`)
import { configFile } from './paths.ts';
import type { HookEntry } from './types.ts'; // task 2 adds `check?: string` to this

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonMap = { [key: string]: JsonValue };

export interface KnowledgeConfig {
  include: string[];
  exclude: string[];
  chunk_lines: number;
  chunk_overlap: number;
  default_top_k: number;
  auto_recall: 'phase' | 'prompt' | 'off';
}

export interface HooksConfig {
  before_plan: HookEntry[];
  after_plan: HookEntry[];
  before_work: HookEntry[];
  after_work: HookEntry[];
}

export interface NewtonConfig {
  plan: { task_size: { warn_kb: number; fail_kb: number }; rewrite_attempts: number };
  work: { commit_per_task: boolean };
  context_monitor: { warn_at: number };
  hooks: HooksConfig;
  knowledge: KnowledgeConfig;
}

export function defaultConfig(): NewtonConfig; // literal shown in Step 3
export class ConfigError extends Error {}
export function mergeConfig(data: JsonMap): NewtonConfig;
export function loadConfig(projectRoot: string): NewtonConfig;
```

New/changed `ConfigError` messages (all prefixed `.newton/config.json: `
by the constructor, same as today's `newton.yml: ` prefix; task 6, 7,
8 depend on this exact wording):

- `unknown key "<key>"` — top-level allow-list now `['plan', 'work', 'context_monitor', 'hooks', 'knowledge']`
- `invalid JSON: <JSON.parse's own message>` — malformed JSON syntax
- `root must be a map` — top-level JSON parsed but isn't an object (e.g. an array or scalar)
- `cannot read <path>: <fs error message>` — read failure other than ENOENT (unchanged behavior, new path)
- `knowledge.include must be an array of strings` / `knowledge.include entries must be strings` / `knowledge.include must not be empty`
- `knowledge.exclude must be an array of strings` / `knowledge.exclude entries must be strings`
- `knowledge.auto_recall must be one of: phase, prompt, off`
- `hooks must be a map` / `hooks: unknown key "<key>"`
- `hooks.<point> must be an array` / `hooks.<point> entries must be maps with a "uses" key` / `hooks.<point>: unknown key "<key>"` (`<point>` is one of `before_plan`, `after_plan`, `before_work`, `after_work`)
- `hooks.<point>: "uses" must match skill:<name> or script:<path>` / `hooks.<point>: "continue_on_error" must be a boolean` / `hooks.<point>: "check" must be a string`

`task_size`/`rewrite_attempts`/`commit_per_task`/`warn_at` messages
and validators are unchanged from current `config.ts`.

- [ ] **Step 1: Write the failing tests**

Replace `plugins/newton/tests/config.test.ts` with this complete file:

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/config.test.ts`
Expected: FAIL — `config.ts` still reads `newton.yml`/YAML, has no
`hooks` section, and uses `roots`/`exclude_dirs` instead of
`include`/`exclude`, so most assertions and bad-case rows above throw
or mismatch against the old implementation.

- [ ] **Step 3: Replace `plugins/newton/scripts/lib/config.ts` with this complete file**

```ts
import { readFileSync } from 'node:fs';
import { configFile } from './paths.ts';
import type { HookEntry } from './types.ts';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonMap = { [key: string]: JsonValue };

export interface KnowledgeConfig {
  include: string[];
  exclude: string[];
  chunk_lines: number;
  chunk_overlap: number;
  default_top_k: number;
  auto_recall: 'phase' | 'prompt' | 'off';
}

export interface HooksConfig {
  before_plan: HookEntry[];
  after_plan: HookEntry[];
  before_work: HookEntry[];
  after_work: HookEntry[];
}

export interface NewtonConfig {
  plan: { task_size: { warn_kb: number; fail_kb: number }; rewrite_attempts: number };
  work: { commit_per_task: boolean };
  context_monitor: { warn_at: number };
  hooks: HooksConfig;
  knowledge: KnowledgeConfig;
}

const CONFIG_LABEL = '.newton/config.json';
const HOOK_USES = /^(skill|script):.+$/;
const HOOK_ENTRY_KEYS = ['uses', 'continue_on_error', 'check'];
const HOOK_POINTS = ['before_plan', 'after_plan', 'before_work', 'after_work'] as const;
const AUTO_RECALL_VALUES = ['phase', 'prompt', 'off'] as const;

export function defaultConfig(): NewtonConfig {
  return {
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
  };
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(`${CONFIG_LABEL}: ${message}`);
    this.name = 'ConfigError';
  }
}

function isMap(v: JsonValue | undefined): v is JsonMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requireMap(v: JsonValue, name: string): JsonMap {
  if (!isMap(v)) throw new ConfigError(`${name} must be a map`);
  return v;
}

function checkKeys(map: JsonMap, allowed: string[], where: string): void {
  for (const key of Object.keys(map)) {
    if (!allowed.includes(key)) throw new ConfigError(`${where}unknown key "${key}"`);
  }
}

function positiveNumber(v: JsonValue, name: string): number {
  if (typeof v !== 'number' || v <= 0) throw new ConfigError(`${name} must be a positive number`);
  return v;
}

function positiveInteger(v: JsonValue, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) {
    throw new ConfigError(`${name} must be a positive integer`);
  }
  return v;
}

function stringArray(v: JsonValue, name: string): string[] {
  if (!Array.isArray(v)) throw new ConfigError(`${name} must be an array of strings`);
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string') throw new ConfigError(`${name} entries must be strings`);
    out.push(item);
  }
  return out;
}

function autoRecallValue(v: JsonValue, name: string): 'phase' | 'prompt' | 'off' {
  if (typeof v !== 'string' || !(AUTO_RECALL_VALUES as readonly string[]).includes(v)) {
    throw new ConfigError(`${name} must be one of: ${AUTO_RECALL_VALUES.join(', ')}`);
  }
  return v as 'phase' | 'prompt' | 'off';
}

function hookEntryArray(v: JsonValue, name: string): HookEntry[] {
  if (!Array.isArray(v)) throw new ConfigError(`${name} must be an array`);
  const out: HookEntry[] = [];
  for (const entry of v) {
    if (!isMap(entry)) throw new ConfigError(`${name} entries must be maps with a "uses" key`);
    checkKeys(entry, HOOK_ENTRY_KEYS, `${name}: `);
    if (typeof entry.uses !== 'string' || !HOOK_USES.test(entry.uses)) {
      throw new ConfigError(`${name}: "uses" must match skill:<name> or script:<path>`);
    }
    if (entry.continue_on_error !== undefined && typeof entry.continue_on_error !== 'boolean') {
      throw new ConfigError(`${name}: "continue_on_error" must be a boolean`);
    }
    if (entry.check !== undefined && typeof entry.check !== 'string') {
      throw new ConfigError(`${name}: "check" must be a string`);
    }
    const hookEntry: HookEntry = { uses: entry.uses, continue_on_error: entry.continue_on_error === true };
    if (typeof entry.check === 'string') hookEntry.check = entry.check;
    out.push(hookEntry);
  }
  return out;
}

function mergeHooks(data: JsonValue, base: HooksConfig): HooksConfig {
  const hooks = requireMap(data, 'hooks');
  checkKeys(hooks, [...HOOK_POINTS], 'hooks: ');
  const next = { ...base };
  for (const point of HOOK_POINTS) {
    if (hooks[point] !== undefined) next[point] = hookEntryArray(hooks[point], `hooks.${point}`);
  }
  return next;
}

function mergeKnowledge(data: JsonValue, base: KnowledgeConfig): KnowledgeConfig {
  const knowledge = requireMap(data, 'knowledge');
  checkKeys(knowledge, ['include', 'exclude', 'chunk_lines', 'chunk_overlap', 'default_top_k', 'auto_recall'], 'knowledge: ');
  const next: KnowledgeConfig = {
    include: knowledge.include !== undefined ? stringArray(knowledge.include, 'knowledge.include') : base.include,
    exclude: knowledge.exclude !== undefined ? stringArray(knowledge.exclude, 'knowledge.exclude') : base.exclude,
    chunk_lines: knowledge.chunk_lines !== undefined
      ? positiveInteger(knowledge.chunk_lines, 'knowledge.chunk_lines')
      : base.chunk_lines,
    chunk_overlap: knowledge.chunk_overlap !== undefined
      ? positiveInteger(knowledge.chunk_overlap, 'knowledge.chunk_overlap')
      : base.chunk_overlap,
    default_top_k: knowledge.default_top_k !== undefined
      ? positiveInteger(knowledge.default_top_k, 'knowledge.default_top_k')
      : base.default_top_k,
    auto_recall: knowledge.auto_recall !== undefined
      ? autoRecallValue(knowledge.auto_recall, 'knowledge.auto_recall')
      : base.auto_recall,
  };
  if (next.include.length === 0) throw new ConfigError('knowledge.include must not be empty');
  if (next.chunk_overlap >= next.chunk_lines) {
    throw new ConfigError(
      `knowledge.chunk_overlap (${next.chunk_overlap}) must be less than knowledge.chunk_lines (${next.chunk_lines})`,
    );
  }
  return next;
}

export function mergeConfig(data: JsonMap): NewtonConfig {
  const config = defaultConfig();
  checkKeys(data, ['plan', 'work', 'context_monitor', 'hooks', 'knowledge'], '');

  if (data.plan !== undefined) {
    const plan = requireMap(data.plan, 'plan');
    checkKeys(plan, ['task_size', 'rewrite_attempts'], 'plan: ');
    if (plan.task_size !== undefined) {
      const size = requireMap(plan.task_size, 'plan.task_size');
      checkKeys(size, ['warn_kb', 'fail_kb'], 'task_size: ');
      if (size.warn_kb !== undefined) config.plan.task_size.warn_kb = positiveNumber(size.warn_kb, 'warn_kb');
      if (size.fail_kb !== undefined) config.plan.task_size.fail_kb = positiveNumber(size.fail_kb, 'fail_kb');
    }
    if (plan.rewrite_attempts !== undefined) {
      const n = plan.rewrite_attempts;
      if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) {
        throw new ConfigError('rewrite_attempts must be a positive integer');
      }
      config.plan.rewrite_attempts = n;
    }
  }

  if (data.work !== undefined) {
    const work = requireMap(data.work, 'work');
    checkKeys(work, ['commit_per_task'], 'work: ');
    if (work.commit_per_task !== undefined) {
      if (typeof work.commit_per_task !== 'boolean') throw new ConfigError('commit_per_task must be a boolean');
      config.work.commit_per_task = work.commit_per_task;
    }
  }

  if (data.context_monitor !== undefined) {
    const monitor = requireMap(data.context_monitor, 'context_monitor');
    checkKeys(monitor, ['warn_at'], 'context_monitor: ');
    if (monitor.warn_at !== undefined) {
      const w = monitor.warn_at;
      if (typeof w !== 'number' || w <= 0 || w > 1) throw new ConfigError('warn_at must be a number in (0, 1]');
      config.context_monitor.warn_at = w;
    }
  }

  if (data.hooks !== undefined) config.hooks = mergeHooks(data.hooks, config.hooks);
  if (data.knowledge !== undefined) config.knowledge = mergeKnowledge(data.knowledge, config.knowledge);

  if (config.plan.task_size.warn_kb > config.plan.task_size.fail_kb) {
    throw new ConfigError(
      `warn_kb (${config.plan.task_size.warn_kb}) must not exceed fail_kb (${config.plan.task_size.fail_kb})`,
    );
  }
  return config;
}

export function loadConfig(projectRoot: string): NewtonConfig {
  const path = configFile(projectRoot);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return defaultConfig();
    throw new ConfigError(`cannot read ${path}: ${(e as Error).message}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new ConfigError(`invalid JSON: ${(e as Error).message}`);
  }
  return mergeConfig(requireMap(data as JsonValue, 'root'));
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/config.test.ts`
Expected: PASS — all tests, 0 failures.

Note (known cross-task boundary, same pattern as the `.newton/knowledge.db`
note in task 1's Step 6 — expected, not a bug to chase here): this
step and Step 2 above scope their `node --test` runs to
`plugins/newton/tests/config.test.ts` only, deliberately, not the
full suite (`node --test plugins/newton/tests/*.test.ts`). `lib/
indexer.ts` is unmodified by this task — it is task 7
(`indexer-globs`, wave 3; this task is wave 2)'s file — and still
reads `knowledge.roots` and `knowledge.exclude_dirs` at runtime (`for
(const root of knowledge.roots) { ... knowledge.exclude_dirs ... }`).
Once this step's `defaultConfig()` ships with `include`/`exclude`
replacing `roots`/`exclude_dirs`, both fields are `undefined` on the
config object `indexer.ts` receives, so `plugins/newton/tests/
indexer.test.ts` — which calls `reindex(store, root,
defaultConfig().knowledge)` — throws `TypeError: knowledge.roots is
not iterable`, and any live `reindex`/MCP call does the same. A full-
suite `node --test plugins/newton/tests/*.test.ts` run goes red on
`indexer.test.ts` starting at this task's commit and stays red until
task 7 rewrites `indexer.ts` to read the glob fields. That failure is
expected here — do not treat it as this task's Step 4 having failed,
and do not edit `indexer.ts` to silence it; that fix belongs entirely
to task 7's own file list.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/config.ts plugins/newton/tests/config.test.ts
git commit -m "$(cat <<'EOF'
feat: rewrite config.ts to read .newton/config.json

Drops config.ts's yaml-lite dependency, adds hooks + knowledge
include/exclude globs + auto_recall per the newton-v2 config format.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```
