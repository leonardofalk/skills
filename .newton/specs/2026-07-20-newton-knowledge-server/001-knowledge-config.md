---
task: 1
slug: knowledge-config
requires: []
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/lib/config.ts
  - plugins/newton/tests/config.test.ts
---

# Task One — `knowledge:` section in `newton.yml`

Read `000-overview.md` first (architecture, Prerequisites, Decision
11). This task **modifies** `plugins/newton/scripts/lib/config.ts` and
`plugins/newton/tests/config.test.ts`, which newton-planning-core task
4 already produces. **Confirm that file exists with task 4's exact
contract before starting** (see this plan's Prerequisites); if it
doesn't exist yet, implement newton-planning-core task 4 first — do
not invent a different config contract here.

Adds one new top-level `NewtonConfig` key, `knowledge`, validated with
the same strict, loud-error style already established in this file:
unknown keys are `ConfigError`s, a missing `newton.yml` still falls
back to full defaults.

**Interfaces (added to the existing file):**

```ts
export interface KnowledgeConfig {
  roots: string[];
  exclude_dirs: string[];
  chunk_lines: number;
  chunk_overlap: number;
  default_top_k: number;
}
// NewtonConfig gains: knowledge: KnowledgeConfig;
```

Defaults: `roots: ['.']`, `exclude_dirs: ['node_modules', '.git',
'.newton', 'dist', 'build']`, `chunk_lines: 60`, `chunk_overlap: 10`,
`default_top_k: 8`.

- [ ] **Step 1: Write the failing tests**

Replace `plugins/newton/tests/config.test.ts` with this complete file
(original task-4 tests kept verbatim, `defaultConfig` assertion
extended, new knowledge tests appended):

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/config.test.ts`
Expected: FAIL — the new `knowledge` assertions and bad-case rows do
not match the task-4 implementation yet.

- [ ] **Step 3: Replace `plugins/newton/scripts/lib/config.ts` with this complete file**

```ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseYamlLite, YamlLiteError, type YamlMap, type YamlValue } from './yaml-lite.ts';

export interface KnowledgeConfig {
  roots: string[];
  exclude_dirs: string[];
  chunk_lines: number;
  chunk_overlap: number;
  default_top_k: number;
}

export interface NewtonConfig {
  plan: { task_size: { warn_kb: number; fail_kb: number }; rewrite_attempts: number };
  work: { commit_per_task: boolean };
  context_monitor: { warn_at: number };
  knowledge: KnowledgeConfig;
}

export const CONFIG_FILE = 'newton.yml';

export function defaultConfig(): NewtonConfig {
  return {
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
  };
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(`${CONFIG_FILE}: ${message}`);
    this.name = 'ConfigError';
  }
}

function isMap(v: YamlValue | undefined): v is YamlMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requireMap(v: YamlValue, name: string): YamlMap {
  if (!isMap(v)) throw new ConfigError(`${name} must be a map`);
  return v;
}

function checkKeys(map: YamlMap, allowed: string[], where: string): void {
  for (const key of Object.keys(map)) {
    if (!allowed.includes(key)) {
      throw new ConfigError(`${where}unknown key "${key}"`);
    }
  }
}

function positiveNumber(v: YamlValue, name: string): number {
  if (typeof v !== 'number' || v <= 0) throw new ConfigError(`${name} must be a positive number`);
  return v;
}

function positiveInteger(v: YamlValue, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) {
    throw new ConfigError(`${name} must be a positive integer`);
  }
  return v;
}

function stringArray(v: YamlValue, name: string): string[] {
  if (!Array.isArray(v)) throw new ConfigError(`${name} must be an array of strings`);
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string') throw new ConfigError(`${name} entries must be strings`);
    out.push(item);
  }
  return out;
}

function mergeKnowledge(data: YamlValue, base: KnowledgeConfig): KnowledgeConfig {
  const knowledge = requireMap(data, 'knowledge');
  checkKeys(knowledge, ['roots', 'exclude_dirs', 'chunk_lines', 'chunk_overlap', 'default_top_k'], 'knowledge: ');
  const next: KnowledgeConfig = {
    roots: knowledge.roots !== undefined ? stringArray(knowledge.roots, 'knowledge.roots') : base.roots,
    exclude_dirs: knowledge.exclude_dirs !== undefined
      ? stringArray(knowledge.exclude_dirs, 'knowledge.exclude_dirs')
      : base.exclude_dirs,
    chunk_lines: knowledge.chunk_lines !== undefined
      ? positiveInteger(knowledge.chunk_lines, 'knowledge.chunk_lines')
      : base.chunk_lines,
    chunk_overlap: knowledge.chunk_overlap !== undefined
      ? positiveInteger(knowledge.chunk_overlap, 'knowledge.chunk_overlap')
      : base.chunk_overlap,
    default_top_k: knowledge.default_top_k !== undefined
      ? positiveInteger(knowledge.default_top_k, 'knowledge.default_top_k')
      : base.default_top_k,
  };
  if (next.roots.length === 0) {
    throw new ConfigError('knowledge.roots must not be empty');
  }
  if (next.chunk_overlap >= next.chunk_lines) {
    throw new ConfigError(
      `knowledge.chunk_overlap (${next.chunk_overlap}) must be less than knowledge.chunk_lines (${next.chunk_lines})`,
    );
  }
  return next;
}

export function mergeConfig(data: YamlMap): NewtonConfig {
  const config = defaultConfig();
  checkKeys(data, ['plan', 'work', 'context_monitor', 'knowledge'], '');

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

  if (data.knowledge !== undefined) {
    config.knowledge = mergeKnowledge(data.knowledge, config.knowledge);
  }

  if (config.plan.task_size.warn_kb > config.plan.task_size.fail_kb) {
    throw new ConfigError(
      `warn_kb (${config.plan.task_size.warn_kb}) must not exceed fail_kb (${config.plan.task_size.fail_kb})`,
    );
  }
  return config;
}

export function loadConfig(projectRoot: string): NewtonConfig {
  const path = join(projectRoot, CONFIG_FILE);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return defaultConfig();
    throw new ConfigError(`cannot read ${path}: ${(e as Error).message}`);
  }
  try {
    return mergeConfig(parseYamlLite(raw));
  } catch (e) {
    if (e instanceof YamlLiteError) throw new ConfigError(e.message);
    throw e;
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/config.test.ts`
Expected: PASS — all tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/config.ts plugins/newton/tests/config.test.ts
git commit -m "$(cat <<'EOF'
feat: add knowledge section to newton.yml config

Extends NewtonConfig with roots/exclude_dirs/chunk_lines/chunk_overlap/
default_top_k for the knowledge-server indexer, same strict-validation
style as the rest of newton.yml.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
