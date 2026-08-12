---
task: 2
slug: prerequisites-check
requires: [1]
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/lib/prerequisites.ts
  - plugins/newton/tests/prerequisites.test.ts
---

# Task Two — `checkPrerequisites`: does the dependency actually exist and is it done?

Read `000-overview.md` first (Decisions 5, 6, 8). Requires Task 1
(`OverviewFrontmatter.prerequisites`). This is the one impure,
filesystem-touching piece of the whole feature — everything else is
pure parsing or CLI wiring.

**Interfaces (produced):**

```ts
export function checkPrerequisites(
  plan: import('./types.ts').PlanDir,
  root: string,
): import('./lint.ts').LintFinding[];
```

For each `plan.overview.prerequisites` entry (a folder name), loads
`<root>/.ai/specs/<name>` via `loadPlanDir`. Missing or unparseable →
one error finding naming the folder and the reason. Loads fine but
`status !== 'done'` → one error finding naming the folder, its `plan:`
slug, and its actual status. Both finding kinds attach to
`plan.overviewFile` — the *dependent* plan's own file, since these are
findings about what's blocking it, not about the prerequisite itself.

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/prerequisites.test.ts`:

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
  mkdirSync(join(root, '.ai', 'specs'), { recursive: true });
  return root;
}

test('no prerequisites declared produces no findings', () => {
  const root = seededRoot();
  const dependentDir = join(root, '.ai', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir, '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 0\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  assert.deepEqual(checkPrerequisites(plan, root), []);
});

test('a done prerequisite produces no findings', () => {
  const root = seededRoot();
  writePlan(join(root, '.ai', 'specs', '2026-01-01-prereq'),
    '---\nplan: prereq\ncreated: 2026-01-01\nstatus: done\ntasks: 0\n---\n# P\n');
  const dependentDir = join(root, '.ai', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 0\nprerequisites:\n  - 2026-01-01-prereq\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  assert.deepEqual(checkPrerequisites(plan, root), []);
});

test('a not-done prerequisite produces one error finding naming the folder, slug, and status', () => {
  const root = seededRoot();
  writePlan(join(root, '.ai', 'specs', '2026-01-01-prereq'),
    '---\nplan: prereq\ncreated: 2026-01-01\nstatus: in_progress\ntasks: 0\n---\n# P\n');
  const dependentDir = join(root, '.ai', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 0\nprerequisites:\n  - 2026-01-01-prereq\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  const findings = checkPrerequisites(plan, root);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
  assert.equal(findings[0].file, '000-overview.md');
  assert.match(findings[0].message, /prerequisite "2026-01-01-prereq" \(plan: prereq\) is not done yet \(status: in_progress\)/);
});

test('a missing prerequisite directory produces one error finding, not a thrown exception', () => {
  const root = seededRoot();
  const dependentDir = join(root, '.ai', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 0\nprerequisites:\n  - 2026-01-01-nonexistent\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  const findings = checkPrerequisites(plan, root);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
  assert.match(findings[0].message, /prerequisite "2026-01-01-nonexistent" could not be loaded/);
});

test('a prerequisite that exists but fails its own frontmatter validation is reported, not thrown', () => {
  const root = seededRoot();
  writePlan(join(root, '.ai', 'specs', '2026-01-01-broken'),
    '---\nplan: broken\ncreated: 2026-01-01\nstatus: wat\ntasks: 0\n---\n# Broken\n');
  const dependentDir = join(root, '.ai', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 0\nprerequisites:\n  - 2026-01-01-broken\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  const findings = checkPrerequisites(plan, root);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /prerequisite "2026-01-01-broken" could not be loaded/);
});

test('multiple prerequisites: only the not-done one produces a finding', () => {
  const root = seededRoot();
  writePlan(join(root, '.ai', 'specs', '2026-01-01-done-one'),
    '---\nplan: done-one\ncreated: 2026-01-01\nstatus: done\ntasks: 0\n---\n# One\n');
  writePlan(join(root, '.ai', 'specs', '2026-01-01-pending-one'),
    '---\nplan: pending-one\ncreated: 2026-01-01\nstatus: ready\ntasks: 0\n---\n# Two\n');
  const dependentDir = join(root, '.ai', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 0\nprerequisites:\n  - 2026-01-01-done-one\n  - 2026-01-01-pending-one\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  const findings = checkPrerequisites(plan, root);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /2026-01-01-pending-one/);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/prerequisites.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` (`prerequisites.ts` does not
exist yet).

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/prerequisites.ts`**

```ts
import { join } from 'node:path';
import { loadPlanDir, PlanValidationError } from './plan.ts';
import type { PlanDir } from './types.ts';
import type { LintFinding } from './lint.ts';

export function checkPrerequisites(plan: PlanDir, root: string): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const dirName of plan.overview.prerequisites) {
    let prereq: PlanDir;
    try {
      prereq = loadPlanDir(join(root, '.ai', 'specs', dirName));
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

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/prerequisites.test.ts`
Expected: PASS — all tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/prerequisites.ts plugins/newton/tests/prerequisites.test.ts
git commit -m "$(cat <<'EOF'
feat: add checkPrerequisites for cross-plan dependency gating

Loads each declared prerequisite plan directory and reports a loud
LintFinding if it's missing, unparseable, or not yet done — never
throws, never silently passes.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
