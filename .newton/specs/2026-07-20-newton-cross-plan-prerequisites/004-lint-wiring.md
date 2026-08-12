---
task: 4
slug: lint-wiring
requires: [2]
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/lint-plan.ts
  - plugins/newton/tests/lint.test.ts
---

# Task Four — wire `checkPrerequisites` into the `lint-plan.ts` CLI

Read `000-overview.md` first (Decision 7 — this is the entire
integration with `newton:work`; no skill prose changes needed because
its entry gate already re-lints unconditionally). Requires Task 2
(`checkPrerequisites`). This task **modifies** the existing
`lint-plan.ts` and extends the existing `lint.test.ts`.

- [ ] **Step 1: Extend `plugins/newton/tests/lint.test.ts`**

Add `mkdirSync` to the existing `node:fs` import (currently
`{ cpSync, mkdtempSync, writeFileSync, readFileSync, rmSync }`):

```ts
import { cpSync, mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
```

Append these tests at the end of the file (after the existing
`'CLI honors --root for newton.yml budgets'` test):

```ts
function buildRootWithPrereq(prereqStatus: string): { root: string; dependentDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'newton-prereq-root-'));
  const specs = join(root, '.ai', 'specs');
  mkdirSync(specs, { recursive: true });

  const prereqDir = join(specs, '2026-01-01-prereq-plan');
  mkdirSync(prereqDir, { recursive: true });
  writeFileSync(join(prereqDir, '000-overview.md'),
    `---\nplan: prereq-plan\ncreated: 2026-01-01\nstatus: ${prereqStatus}\ntasks: 0\n---\n# Prereq\n`);

  const dependentDir = join(specs, '2026-01-02-dependent-plan');
  mkdirSync(dependentDir, { recursive: true });
  writeFileSync(join(dependentDir, '000-overview.md'),
    '---\nplan: dependent-plan\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-prereq-plan\n---\n# Dependent\n');
  writeFileSync(join(dependentDir, '001-only.md'),
    '---\ntask: 1\nslug: only\nrequires: []\nstatus: pending\nfiles:\n  - out.ts\n---\n# T1\n');

  return { root, dependentDir };
}

test('CLI passes when a declared prerequisite is done', () => {
  const { root, dependentDir } = buildRootWithPrereq('done');
  const out = execFileSync(process.execPath, [CLI, dependentDir, '--root', root], { encoding: 'utf8' });
  assert.match(out, /plan lint: OK/);
});

test('CLI fails loudly when a declared prerequisite is not done', () => {
  const { root, dependentDir } = buildRootWithPrereq('in_progress');
  try {
    execFileSync(process.execPath, [CLI, dependentDir, '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /prerequisite "2026-01-01-prereq-plan" \(plan: prereq-plan\) is not done yet \(status: in_progress\)/);
  }
});

test('CLI fails loudly when a declared prerequisite directory does not exist', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-prereq-root-'));
  mkdirSync(join(root, '.ai', 'specs'), { recursive: true });
  const dependentDir = join(root, '.ai', 'specs', '2026-01-02-dependent-plan');
  mkdirSync(dependentDir, { recursive: true });
  writeFileSync(join(dependentDir, '000-overview.md'),
    '---\nplan: dependent-plan\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-nonexistent\n---\n# Dependent\n');
  writeFileSync(join(dependentDir, '001-only.md'),
    '---\ntask: 1\nslug: only\nrequires: []\nstatus: pending\nfiles:\n  - out.ts\n---\n# T1\n');
  try {
    execFileSync(process.execPath, [CLI, dependentDir, '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /prerequisite "2026-01-01-nonexistent" could not be loaded/);
  }
});

test('CLI reports both a lint finding and a prerequisite finding together when both are broken', () => {
  const { root, dependentDir } = buildRootWithPrereq('ready');
  const t1 = readFileSync(join(dependentDir, '001-only.md'), 'utf8');
  writeFileSync(join(dependentDir, '001-only.md'), `${t1}\nTODO: fill in\n`);
  try {
    execFileSync(process.execPath, [CLI, dependentDir, '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /placeholder "TODO"/);
    assert.match(err.stdout, /prerequisite "2026-01-01-prereq-plan".*is not done yet \(status: ready\)/);
  }
});
```

- [ ] **Step 2: Run tests to verify the new ones fail**

Run: `node --test plugins/newton/tests/lint.test.ts`
Expected: the 4 new tests FAIL (`lint-plan.ts` doesn't check
prerequisites yet, so all four currently exit 0 instead of the
expected 1); every pre-existing test in the file still PASSES.

- [ ] **Step 3: Update `plugins/newton/scripts/lint-plan.ts`**

Replace the full file with:

```ts
import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
import { loadConfig, ConfigError } from './lib/config.ts';
import { lintPlan } from './lib/lint.ts';
import { checkPrerequisites } from './lib/prerequisites.ts';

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
    const findings = [...lintPlan(plan, loadConfig(root)), ...checkPrerequisites(plan, root)];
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

The only change from the previous version: the new import and the
`findings` line now concatenates `checkPrerequisites(plan, root)`.
Everything else — argument parsing, error handling, exit codes — is
byte-identical.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/lint.test.ts`
Expected: PASS — all tests, 0 failures. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lint-plan.ts plugins/newton/tests/lint.test.ts
git commit -m "$(cat <<'EOF'
feat: wire prerequisite checking into the lint-plan CLI

newton:work's entry gate already re-lints unconditionally, so this
one merge is the entire integration — no orchestration prose changes
needed.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
