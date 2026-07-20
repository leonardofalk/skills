---
task: 5
slug: lint
requires: [2, 3, 4]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/scripts/lib/lint.ts
  - plugins/newton/scripts/lint-plan.ts
  - plugins/newton/tests/lint.test.ts
  - plugins/newton/tests/fixtures/valid-plan/000-overview.md
  - plugins/newton/tests/fixtures/valid-plan/001-first.md
  - plugins/newton/tests/fixtures/valid-plan/002-second.md
---

# Task Five — Deterministic plan lint

Read `000-overview.md` first. Requires Tasks 2, 3, 4.

Lint is the free, instant gate that runs before any verifier agent.
Rules (all deterministic): task-count match, unique slugs, DAG
integrity (via `computeWaves`), size budgets from `newton.yml`,
placeholder scan, same-wave file collisions. Path sanity and schema
checks already happen in `loadPlanDir` (Task 2). File *existence* is
deliberately not checked here — `files:` entries may be created by the
task; semantic existence claims belong to the verifier agent (see
overview, "Plan-Time Deviations").

**Interfaces (produced):**

```ts
// lib/lint.ts
export interface LintFinding { severity: 'error' | 'warning'; file: string; message: string }
export function lintPlan(plan: PlanDir, config: NewtonConfig): LintFinding[]; // errors sorted first

// lint-plan.ts (CLI: node lint-plan.ts <plan-dir> [--root <project-root>])
export function main(argv: string[]): number; // 0 clean/warnings, 1 errors, 2 usage
```

- [ ] **Step 1: Create the committed valid fixture**

Create `plugins/newton/tests/fixtures/valid-plan/000-overview.md`:

```markdown
---
plan: fixture-demo
created: 2026-07-19
status: ready
tasks: 2
---

# Fixture Demo

A minimal valid Newton plan used by lint and e2e tests.
```

Create `plugins/newton/tests/fixtures/valid-plan/001-first.md`:

```markdown
---
task: 1
slug: first
requires: []
status: pending
files:
  - src/one.ts
---

# Task One

Create `src/one.ts`.
```

Create `plugins/newton/tests/fixtures/valid-plan/002-second.md`:

```markdown
---
task: 2
slug: second
requires: [1]
status: pending
files:
  - src/two.ts
---

# Task Two

Create `src/two.ts` using `src/one.ts`.
```

- [ ] **Step 2: Write the failing tests**

Create `plugins/newton/tests/lint.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlanDir } from '../scripts/lib/plan.ts';
import { defaultConfig } from '../scripts/lib/config.ts';
import { lintPlan } from '../scripts/lib/lint.ts';

const FIXTURE = new URL('./fixtures/valid-plan', import.meta.url).pathname;

function brokenCopy(mutate: (dir: string) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'newton-lint-'));
  cpSync(FIXTURE, dir, { recursive: true });
  mutate(dir);
  return dir;
}

function errorsOf(dir: string) {
  return lintPlan(loadPlanDir(dir), defaultConfig()).filter((f) => f.severity === 'error');
}

test('valid fixture lints clean', () => {
  assert.deepEqual(lintPlan(loadPlanDir(FIXTURE), defaultConfig()), []);
});

test('flags task-count mismatch against overview frontmatter', () => {
  const dir = brokenCopy((d) => {
    const ov = readFileSync(join(d, '000-overview.md'), 'utf8');
    writeFileSync(join(d, '000-overview.md'), ov.replace('tasks: 2', 'tasks: 5'));
  });
  assert.match(errorsOf(dir)[0].message, /tasks: 5 but 2 task files exist/);
});

test('flags placeholders in task bodies', () => {
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\nTODO: finish this\n`);
  });
  assert.match(errorsOf(dir)[0].message, /placeholder "TODO"/);
});

test('flags dependency cycles as DAG errors', () => {
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), t.replace('requires: []', 'requires: [2]'));
  });
  assert.match(errorsOf(dir)[0].message, /dependency cycle/);
});

test('flags same-wave file collisions', () => {
  const dir = brokenCopy((d) => {
    let t = readFileSync(join(d, '002-second.md'), 'utf8');
    t = t.replace('requires: [1]', 'requires: []').replace('src/two.ts', 'src/one.ts');
    writeFileSync(join(d, '002-second.md'), t);
  });
  assert.match(errorsOf(dir)[0].message, /same-wave collision: tasks 1, 2 both touch "src\/one\.ts"/);
});

test('enforces size budgets: warning above warn_kb, error above fail_kb', () => {
  const pad = (kb: number) => `x`.repeat(kb * 1024);
  const config = defaultConfig();
  config.plan.task_size = { warn_kb: 1, fail_kb: 2 };
  const warnDir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\n${pad(1)}\n`);
  });
  const warnings = lintPlan(loadPlanDir(warnDir), config).filter((f) => f.severity === 'warning');
  assert.match(warnings[0].message, /above the 1 KB warning threshold/);
  const failDir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\n${pad(2)}\n`);
  });
  const failErrors = lintPlan(loadPlanDir(failDir), config).filter((f) => f.severity === 'error');
  assert.match(failErrors[0].message, /above the 2 KB hard limit/);
});

test('flags duplicate slugs across different task numbers', () => {
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '002-second.md'), 'utf8');
    writeFileSync(join(d, '002-first.md'), t.replace('slug: second', 'slug: first'));
    rmSync(join(d, '002-second.md'));
  });
  assert.match(errorsOf(dir)[0].message, /duplicate slug "first" used by tasks 1, 2/);
});

const CLI = new URL('../scripts/lint-plan.ts', import.meta.url).pathname;

test('CLI exits 0 with OK on the valid fixture', () => {
  const out = execFileSync(process.execPath, [CLI, FIXTURE], { encoding: 'utf8' });
  assert.match(out, /plan lint: OK/);
});

test('CLI exits 1 and prints findings on a broken plan', () => {
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\nTBD\n`);
  });
  try {
    execFileSync(process.execPath, [CLI, dir], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /placeholder "TBD"/);
  }
});

test('CLI exits 2 on usage errors', () => {
  assert.throws(
    () => execFileSync(process.execPath, [CLI], { encoding: 'utf8', stdio: 'pipe' }),
    (e: unknown) => (e as { status: number }).status === 2,
  );
});

test('CLI honors --root for newton.yml budgets', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-root-'));
  writeFileSync(join(root, 'newton.yml'), 'plan:\n  task_size:\n    warn_kb: 1\n    fail_kb: 1\n');
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\n${'y'.repeat(1500)}\n`);
  });
  try {
    execFileSync(process.execPath, [CLI, dir, '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    assert.match((e as { stdout: string }).stdout, /above the 1 KB hard limit/);
  }
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/lint.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` for `../scripts/lib/lint.ts`.

- [ ] **Step 4: Implement `plugins/newton/scripts/lib/lint.ts`**

```ts
import type { NewtonConfig } from './config.ts';
import type { PlanDir } from './types.ts';
import { computeWaves, DagError } from './dag.ts';

export interface LintFinding { severity: 'error' | 'warning'; file: string; message: string }

const KB = 1024;
const PLACEHOLDER = /\b(?:TBD|TODO|FIXME)\b|implement later/;

export function lintPlan(plan: PlanDir, config: NewtonConfig): LintFinding[] {
  const findings: LintFinding[] = [];
  const error = (file: string, message: string): void => {
    findings.push({ severity: 'error', file, message });
  };
  const warning = (file: string, message: string): void => {
    findings.push({ severity: 'warning', file, message });
  };

  if (plan.overview.tasks !== plan.tasks.length) {
    error(plan.overviewFile, `frontmatter says tasks: ${plan.overview.tasks} but ${plan.tasks.length} task files exist`);
  }

  const bySlug = new Map<string, number[]>();
  for (const t of plan.tasks) {
    bySlug.set(t.frontmatter.slug, [...(bySlug.get(t.frontmatter.slug) ?? []), t.frontmatter.task]);
  }
  for (const [slug, ids] of bySlug) {
    if (ids.length > 1) error(plan.dir, `duplicate slug "${slug}" used by tasks ${ids.join(', ')}`);
  }

  const { warn_kb, fail_kb } = config.plan.task_size;
  for (const t of plan.tasks) {
    if (t.sizeBytes > fail_kb * KB) {
      error(t.file, `task file is ${t.sizeBytes} bytes, above the ${fail_kb} KB hard limit — split the task`);
    } else if (t.sizeBytes > warn_kb * KB) {
      warning(t.file, `task file is ${t.sizeBytes} bytes, above the ${warn_kb} KB warning threshold`);
    }
    const hit = PLACEHOLDER.exec(t.body);
    if (hit !== null) error(t.file, `placeholder "${hit[0]}" found — tasks must be fully specified`);
  }

  let waves: number[][] | null = null;
  try {
    waves = computeWaves(plan.tasks.map((t) => ({ task: t.frontmatter.task, requires: t.frontmatter.requires })));
  } catch (e) {
    if (e instanceof DagError) error(plan.dir, e.message);
    else throw e;
  }

  if (waves !== null) {
    const filesByTask = new Map(plan.tasks.map((t) => [t.frontmatter.task, t.frontmatter.files]));
    for (const wave of waves) {
      const owners = new Map<string, number[]>();
      for (const id of wave) {
        for (const f of filesByTask.get(id) ?? []) {
          owners.set(f, [...(owners.get(f) ?? []), id]);
        }
      }
      for (const [f, ids] of owners) {
        if (ids.length > 1) {
          error(plan.dir, `same-wave collision: tasks ${ids.join(', ')} both touch "${f}" — add a dependency between them`);
        }
      }
    }
  }

  const rank = { error: 0, warning: 1 };
  return [...findings].sort((a, b) => rank[a.severity] - rank[b.severity]);
}
```

- [ ] **Step 5: Implement `plugins/newton/scripts/lint-plan.ts`**

```ts
import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
import { loadConfig, ConfigError } from './lib/config.ts';
import { lintPlan } from './lib/lint.ts';

const USAGE = 'usage: lint-plan.ts <plan-dir> [--root <project-root>]\n';

export function main(argv: string[]): number {
  let root = process.cwd();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') {
      const value = argv[i + 1];
      if (value === undefined) {
        process.stderr.write(USAGE);
        return 2;
      }
      root = value;
      i += 1;
    } else {
      positional.push(argv[i]);
    }
  }
  const [dir, ...extra] = positional;
  if (dir === undefined || extra.length > 0) {
    process.stderr.write(USAGE);
    return 2;
  }
  try {
    const plan = loadPlanDir(dir);
    const findings = lintPlan(plan, loadConfig(root));
    for (const f of findings) process.stdout.write(`${f.severity}: ${f.file}: ${f.message}\n`);
    const errors = findings.filter((f) => f.severity === 'error').length;
    if (errors > 0) {
      process.stderr.write(`plan lint: ${errors} error(s)\n`);
      return 1;
    }
    process.stdout.write('plan lint: OK\n');
    return 0;
  } catch (e) {
    if (e instanceof PlanValidationError || e instanceof ConfigError) {
      process.stderr.write(`${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/lint.test.ts`
Expected: PASS. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 7: Commit**

```bash
git add plugins/newton/scripts/lib/lint.ts plugins/newton/scripts/lint-plan.ts plugins/newton/tests/lint.test.ts plugins/newton/tests/fixtures/
git commit -m "$(cat <<'EOF'
feat: add deterministic plan lint library and CLI

Task-count, slug uniqueness, DAG integrity, size budgets from
newton.yml, placeholder scan and same-wave file collisions.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
