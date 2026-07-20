---
task: 4
slug: config
requires: [1]
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/lib/config.ts
  - plugins/newton/tests/config.test.ts
---

# Task Four — newton.yml settings loader

Read `000-overview.md` first. Requires Task 1 (`yaml-lite.ts`).

`newton.yml` lives at the **consuming project's root** and holds
global Newton settings only — never lifecycle hooks (those live in
each plan's overview frontmatter). A missing file means defaults; a
*malformed* file is a loud `ConfigError`, never silently ignored.

**Interfaces (produced):**

```ts
// lib/config.ts
export interface NewtonConfig {
  plan: { task_size: { warn_kb: number; fail_kb: number }; rewrite_attempts: number };
  work: { commit_per_task: boolean };
  context_monitor: { warn_at: number };
}
export const CONFIG_FILE = 'newton.yml';
export function defaultConfig(): NewtonConfig; // fresh object per call — safe to modify
export class ConfigError extends Error {}
export function mergeConfig(data: YamlMap): NewtonConfig; // pure; strict unknown-key rejection
export function loadConfig(projectRoot: string): NewtonConfig; // reads <root>/newton.yml
```

Defaults: `warn_kb: 16`, `fail_kb: 32`, `rewrite_attempts: 2`,
`commit_per_task: true`, `warn_at: 0.5`.

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/config.test.ts`:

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
  });
  assert.notEqual(a, defaultConfig()); // no shared mutable singleton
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
});

test('mergeConfig accepts a full valid map', () => {
  const cfg = mergeConfig({
    plan: { task_size: { warn_kb: 4, fail_kb: 8 }, rewrite_attempts: 1 },
    work: { commit_per_task: false },
    context_monitor: { warn_at: 0.8 },
  });
  assert.equal(cfg.plan.rewrite_attempts, 1);
  assert.equal(cfg.work.commit_per_task, false);
  assert.equal(cfg.context_monitor.warn_at, 0.8);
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
Expected: FAIL — `ERR_MODULE_NOT_FOUND` for `../scripts/lib/config.ts`.

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/config.ts`**

```ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseYamlLite, YamlLiteError, type YamlMap, type YamlValue } from './yaml-lite.ts';

export interface NewtonConfig {
  plan: { task_size: { warn_kb: number; fail_kb: number }; rewrite_attempts: number };
  work: { commit_per_task: boolean };
  context_monitor: { warn_at: number };
}

export const CONFIG_FILE = 'newton.yml';

export function defaultConfig(): NewtonConfig {
  return {
    plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 },
    work: { commit_per_task: true },
    context_monitor: { warn_at: 0.5 },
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

export function mergeConfig(data: YamlMap): NewtonConfig {
  const config = defaultConfig();
  checkKeys(data, ['plan', 'work', 'context_monitor'], '');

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
Expected: PASS. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/config.ts plugins/newton/tests/config.test.ts
git commit -m "$(cat <<'EOF'
feat: add newton.yml settings loader with strict validation

Missing file falls back to defaults; malformed files, unknown keys and
out-of-range values raise loud ConfigError with the offending path.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
