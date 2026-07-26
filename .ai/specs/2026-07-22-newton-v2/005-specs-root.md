---
task: 5
slug: specs-root
requires: [1]
status: done
files:
  - plugins/newton/scripts/lib/prerequisites.ts
  - plugins/newton/scripts/lib/tools.ts
  - plugins/newton/tests/prerequisites.test.ts
  - plugins/newton/tests/lint.test.ts
---

# Task Five — Specs Root

Read `000-overview.md` first.

## Interfaces

Consumed from task 1 (`plugins/newton/scripts/lib/paths.ts`):

```ts
export function specsDir(projectRoot: string): string;
// -> join(projectRoot, '.newton', 'specs')
```

Task 1's own file names this export `specsDir` exactly (see its
`001-paths-layout.md` Interfaces section, which also names this task
as one of its consumers). If task 1 landed with a different export
name, update the import and call site below to match it — the
behavior contract (a function taking `projectRoot: string` and
returning the tracked specs root) is what this task depends on, not
the literal identifier.

Produced/changed by this task:

```ts
// plugins/newton/scripts/lib/prerequisites.ts
export function checkPrerequisites(plan: PlanDir, root: string): LintFinding[];
```

Signature is unchanged (still `(plan, root) => LintFinding[]`, still
imported the same way by `lint-plan.ts`). Only the internal
prerequisite-directory resolution changes: `join(root, '.ai', 'specs',
dirName)` becomes `join(specsDir(root), dirName)`.

`plugins/newton/scripts/lib/tools.ts`'s `search` MCP tool
`description` string:

- Before: `'Hybrid full-text search (BM25) over indexed repo code, docs, and .ai/specs plans.'`
- After: `'Hybrid full-text search (BM25) over indexed repo code, docs, and .newton/specs plans.'`

This is the only line in `tools.ts` this task touches — a string
literal, no behavior change (the indexer's actual root is decided by
task 7, `indexer-globs`; this task only fixes the description text so
it doesn't lie about the new layout while task 7 is still pending).

**Verified unchanged, not part of this task's scope:** `lint-plan.ts`,
`plan-status.ts`, and `plan-waves.ts` were each read in full while
writing this task file. All three already require an explicit
`<plan-dir>` positional argument with no default — `lint-plan.ts` and
`plan-waves.ts` fail with a usage message and exit code `2` when it is
missing; `plan-status.ts` does the same. `lint-plan.ts`'s `--root`
flag defaults to `process.cwd()`, but that is the *project* root
passed into `loadConfig()` and `checkPrerequisites()`, not a plan-dir
default — it needs no change here, since `checkPrerequisites` resolves
prerequisite directories via `specsDir(root)` internally regardless of
where `root` itself came from. This satisfies the overview's bootstrap
constraint (every plan CLI keeps accepting an explicit plan-directory
argument) without touching any of the three CLI files.

`plugins/newton/tests/lint.test.ts` is a **test-fixture fix only**,
not a production-behavior change: two spots in that file build their
own project roots and seed prerequisite plan directories directly
under a hardcoded `join(root, '.ai', 'specs', ...)` path, then drive
`lint-plan.ts` at the CLI level (`execFileSync`) against them. Once
Step 3 below repoints `checkPrerequisites` to resolve via
`specsDir(root)` (`.newton/specs`), those two fixture sites are
seeding a directory the CLI no longer looks in, and go stale — no
production file changes as a result.

## Steps

- [ ] **Step 1: Write the failing test — repoint the fixture at `.newton/specs`.**

  Replace `plugins/newton/tests/prerequisites.test.ts` in full with:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
  import { tmpdir } from 'node:os';
  import { join } from 'node:path';
  import { loadPlanDir } from '../scripts/lib/plan.ts';
  import { checkPrerequisites } from '../scripts/lib/prerequisites.ts';

  function writePlan(dir: string, overview: string, tasks: Record<string, string> = {}): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '000-overview.md'), overview);
    for (const [name, content] of Object.entries(tasks)) writeFileSync(join(dir, name), content);
  }

  function seededRoot(): string {
    const root = mkdtempSync(join(tmpdir(), 'newton-prereq-'));
    mkdirSync(join(root, '.newton', 'specs'), { recursive: true });
    return root;
  }

  test('no prerequisites declared produces no findings', () => {
    const root = seededRoot();
    const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
    writePlan(dependentDir, '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\n---\n# D\n');
    const plan = loadPlanDir(dependentDir);
    assert.deepEqual(checkPrerequisites(plan, root), []);
  });

  test('a done prerequisite produces no findings', () => {
    const root = seededRoot();
    writePlan(join(root, '.newton', 'specs', '2026-01-01-prereq'),
      '---\nplan: prereq\ncreated: 2026-01-01\nstatus: done\ntasks: 1\n---\n# P\n');
    const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
    writePlan(dependentDir,
      '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-prereq\n---\n# D\n');
    const plan = loadPlanDir(dependentDir);
    assert.deepEqual(checkPrerequisites(plan, root), []);
  });

  test('a not-done prerequisite produces one error finding naming the folder, slug, and status', () => {
    const root = seededRoot();
    writePlan(join(root, '.newton', 'specs', '2026-01-01-prereq'),
      '---\nplan: prereq\ncreated: 2026-01-01\nstatus: in_progress\ntasks: 1\n---\n# P\n');
    const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
    writePlan(dependentDir,
      '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-prereq\n---\n# D\n');
    const plan = loadPlanDir(dependentDir);
    const findings = checkPrerequisites(plan, root);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].severity, 'error');
    assert.equal(findings[0].file, '000-overview.md');
    assert.match(findings[0].message, /prerequisite "2026-01-01-prereq" \(plan: prereq\) is not done yet \(status: in_progress\)/);
  });

  test('a missing prerequisite directory produces one error finding, not a thrown exception', () => {
    const root = seededRoot();
    const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
    writePlan(dependentDir,
      '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-nonexistent\n---\n# D\n');
    const plan = loadPlanDir(dependentDir);
    const findings = checkPrerequisites(plan, root);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].severity, 'error');
    assert.match(findings[0].message, /prerequisite "2026-01-01-nonexistent" could not be loaded/);
  });

  test('a prerequisite that exists but fails its own frontmatter validation is reported, not thrown', () => {
    const root = seededRoot();
    writePlan(join(root, '.newton', 'specs', '2026-01-01-broken'),
      '---\nplan: broken\ncreated: 2026-01-01\nstatus: wat\ntasks: 1\n---\n# Broken\n');
    const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
    writePlan(dependentDir,
      '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-broken\n---\n# D\n');
    const plan = loadPlanDir(dependentDir);
    const findings = checkPrerequisites(plan, root);
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /prerequisite "2026-01-01-broken" could not be loaded/);
  });

  test('multiple prerequisites: only the not-done one produces a finding', () => {
    const root = seededRoot();
    writePlan(join(root, '.newton', 'specs', '2026-01-01-done-one'),
      '---\nplan: done-one\ncreated: 2026-01-01\nstatus: done\ntasks: 1\n---\n# One\n');
    writePlan(join(root, '.newton', 'specs', '2026-01-01-pending-one'),
      '---\nplan: pending-one\ncreated: 2026-01-01\nstatus: ready\ntasks: 1\n---\n# Two\n');
    const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
    writePlan(dependentDir,
      '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-done-one\n  - 2026-01-01-pending-one\n---\n# D\n');
    const plan = loadPlanDir(dependentDir);
    const findings = checkPrerequisites(plan, root);
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /2026-01-01-pending-one/);
  });
  ```

  The only change from the current file is every `join(root, '.ai',
  'specs', ...)` becoming `join(root, '.newton', 'specs', ...)`
  (including inside `seededRoot()`). `prerequisites.ts` itself is not
  touched yet, so it still resolves against `.ai/specs` — this fixture
  now seeds plans nobody looks for.

- [ ] **Step 2: Run it — it must fail (implementation still reads `.ai/specs`).**

  ```bash
  node --test plugins/newton/tests/prerequisites.test.ts
  ```

  Expected: 3 of the 6 tests fail — `no prerequisites declared
  produces no findings` and `a missing prerequisite directory produces
  one error finding, not a thrown exception` still pass by coincidence
  (an empty prerequisite list has nothing to resolve; a nonexistent
  slug is "not found" under either root), but every test that seeds a
  *real* prerequisite directory now fails because `prerequisites.ts`
  looks for it under `.ai/specs` while the fixture wrote it under
  `.newton/specs`. Summary:

  ```
  ℹ tests 6
  ℹ suites 0
  ℹ pass 3
  ℹ fail 3
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```

  with these three named as failing:

  ```
  ✖ a done prerequisite produces no findings
  ✖ a not-done prerequisite produces one error finding naming the folder, slug, and status
  ✖ multiple prerequisites: only the not-done one produces a finding
  ```

  The `a not-done prerequisite ...` failure's assertion body reads:

  ```
  AssertionError [ERR_ASSERTION]: The input did not match the regular expression /prerequisite "2026-01-01-prereq" \(plan: prereq\) is not done yet \(status: in_progress\)/. Input:

  'prerequisite "2026-01-01-prereq" could not be loaded: cannot read plan directory: /tmp/newton-prereq-XXXXXX/.ai/specs/2026-01-01-prereq'
  ```

  `newton-prereq-XXXXXX` is `mkdtempSync`'s randomized suffix — it
  differs on every run (this randomness is inherent to the existing
  fixture, not new). What must match exactly is the rest of the
  message: `could not be loaded: cannot read plan directory:
  .../.ai/specs/2026-01-01-prereq` — proof the lookup is still hitting
  the old root.

- [ ] **Step 3: Implement — repoint `prerequisites.ts` at `.newton/specs` via `specsDir()`.**

  Replace `plugins/newton/scripts/lib/prerequisites.ts` in full with:

  ```ts
  import { join } from 'node:path';
  import { loadPlanDir, PlanValidationError } from './plan.ts';
  import { specsDir } from './paths.ts';
  import type { PlanDir } from './types.ts';
  import type { LintFinding } from './lint.ts';

  export function checkPrerequisites(plan: PlanDir, root: string): LintFinding[] {
    const findings: LintFinding[] = [];
    for (const dirName of plan.overview.prerequisites) {
      let prereq: PlanDir;
      try {
        prereq = loadPlanDir(join(specsDir(root), dirName));
      } catch (e) {
        const reason = e instanceof PlanValidationError ? e.issues.join('; ') : (e as Error).message;
        findings.push({
          severity: 'error',
          file: plan.overviewFile,
          message: `prerequisite "${dirName}" could not be loaded: ${reason}`,
        });
        continue;
      }
      if (prereq.overview.status !== 'done') {
        findings.push({
          severity: 'error',
          file: plan.overviewFile,
          message: `prerequisite "${dirName}" (plan: ${prereq.overview.plan}) is not done yet (status: ${prereq.overview.status}) — run newton:work on it first`,
        });
      }
    }
    return findings;
  }
  ```

  Then, in `plugins/newton/scripts/lib/tools.ts`, change the `search`
  tool's `description` field. Find this exact line:

  ```ts
      description: 'Hybrid full-text search (BM25) over indexed repo code, docs, and .ai/specs plans.',
  ```

  and replace it with:

  ```ts
      description: 'Hybrid full-text search (BM25) over indexed repo code, docs, and .newton/specs plans.',
  ```

  No other line in `tools.ts` changes.

- [ ] **Step 4: Run it again — it must pass.**

  ```bash
  node --test plugins/newton/tests/prerequisites.test.ts
  ```

  Expected:

  ```
  ✔ no prerequisites declared produces no findings
  ✔ a done prerequisite produces no findings
  ✔ a not-done prerequisite produces one error finding naming the folder, slug, and status
  ✔ missing prerequisite directory produces one error finding, not a thrown exception
  ✔ a prerequisite that exists but fails its own frontmatter validation is reported, not thrown
  ✔ multiple prerequisites: only the not-done one produces a finding
  ℹ tests 6
  ℹ suites 0
  ℹ pass 6
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```

  (Exact per-test durations vary and are not part of the pass/fail
  contract; the `✔`/`ℹ` line shapes and the `pass 6` / `fail 0` totals
  are.)

- [ ] **Step 5: Fix `lint.test.ts`'s CLI-level prerequisite fixtures — same `.ai/specs` → `.newton/specs` repoint, this time in the CLI-level fixtures.**

  `lint.test.ts` drives `lint-plan.ts` end-to-end via `execFileSync`
  for its prerequisite coverage, and two spots in that file still
  hardcode `.ai/specs` when seeding fixture roots. After Step 3,
  `checkPrerequisites` resolves prerequisite directories under
  `specsDir(root)` (`.newton/specs`), so these two spots now seed a
  directory the CLI no longer looks in. Confirm the breakage first:

  ```bash
  node --test plugins/newton/tests/lint.test.ts
  ```

  Expected: 3 of the 15 tests fail — `CLI fails loudly when a
  declared prerequisite directory does not exist` still passes by
  coincidence (a nonexistent slug is "not found" under either root,
  same reasoning as Step 2's coincidental passes), but every test
  built on `buildRootWithPrereq()` (which seeds a *real* prerequisite
  directory) now fails:

  ```
  ℹ tests 15
  ℹ suites 0
  ℹ pass 12
  ℹ fail 3
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```

  with these three named as failing:

  ```
  ✖ CLI passes when a declared prerequisite is done
  ✖ CLI fails loudly when a declared prerequisite is not done
  ✖ CLI reports both a lint finding and a prerequisite finding together when both are broken
  ```

  Now fix the two fixture sites. First, inside `buildRootWithPrereq()`
  (the shared helper used by three of the four prerequisite CLI
  tests), find this exact block:

  ```ts
  function buildRootWithPrereq(prereqStatus: string): { root: string; dependentDir: string } {
    const root = mkdtempSync(join(tmpdir(), 'newton-prereq-root-'));
    const specs = join(root, '.ai', 'specs');
    mkdirSync(specs, { recursive: true });
  ```

  and replace it with:

  ```ts
  function buildRootWithPrereq(prereqStatus: string): { root: string; dependentDir: string } {
    const root = mkdtempSync(join(tmpdir(), 'newton-prereq-root-'));
    const specs = join(root, '.newton', 'specs');
    mkdirSync(specs, { recursive: true });
  ```

  Second, inside the standalone test `'CLI fails loudly when a
  declared prerequisite directory does not exist'` (the one test that
  builds its own root inline instead of calling the helper), find this
  exact block:

  ```ts
  test('CLI fails loudly when a declared prerequisite directory does not exist', () => {
    const root = mkdtempSync(join(tmpdir(), 'newton-prereq-root-'));
    mkdirSync(join(root, '.ai', 'specs'), { recursive: true });
    const dependentDir = join(root, '.ai', 'specs', '2026-01-02-dependent-plan');
  ```

  and replace it with:

  ```ts
  test('CLI fails loudly when a declared prerequisite directory does not exist', () => {
    const root = mkdtempSync(join(tmpdir(), 'newton-prereq-root-'));
    mkdirSync(join(root, '.newton', 'specs'), { recursive: true });
    const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent-plan');
  ```

  No other line in `lint.test.ts` changes — every other test in the
  file builds its fixtures from `FIXTURE` (`tests/fixtures/valid-plan`)
  or `brokenCopy()`, neither of which touches `.ai/specs` or
  `.newton/specs` at all. Re-run to confirm the fix:

  ```bash
  node --test plugins/newton/tests/lint.test.ts
  ```

  Expected:

  ```
  ℹ tests 15
  ℹ suites 0
  ℹ pass 15
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```

- [ ] **Step 6: Run the full suite to confirm nothing else broke.**

  ```bash
  node --test plugins/newton/tests/*.test.ts 2>&1 | tail -8
  ```

  Expected: the final summary shows `ℹ fail 0`. `tools.ts` has no
  dedicated behavioral test asserting the exact `description` string
  (only schema/handler tests), so this run's job is confirming the
  string edit didn't break parsing or any other suite, not asserting
  the new text — that's covered by Step 3's exact-line replacement
  being the only change made. `lint.test.ts`'s two fixture sites are
  already repointed by Step 5, so this run's `.newton/specs` lookups
  resolve everywhere the suite exercises `checkPrerequisites`, whether
  through `prerequisites.test.ts`'s direct calls or `lint.test.ts`'s
  CLI-level `execFileSync` invocations.

- [ ] **Step 7: Commit.**

  ```bash
  git add plugins/newton/scripts/lib/prerequisites.ts \
    plugins/newton/scripts/lib/tools.ts \
    plugins/newton/tests/prerequisites.test.ts \
    plugins/newton/tests/lint.test.ts
  git commit -m "feat: resolve plan prerequisites against .newton/specs"
  ```
