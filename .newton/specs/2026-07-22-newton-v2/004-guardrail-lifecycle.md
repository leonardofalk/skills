---
task: 4
slug: guardrail-lifecycle
requires: [1, 2]
status: done
files:
  - plugins/newton/scripts/lib/guardrails.ts
  - plugins/newton/scripts/plan-status.ts
  - plugins/newton/tests/guardrails.test.ts
  - plugins/newton/tests/status.test.ts
---

# Task Four — Guardrail Lifecycle

Read `000-overview.md` first (Decisions 6 and 7, and the Error
Handling section's guard-rail bullet). Requires Task 1 (`lib/paths.ts`)
and Task 2 (`check?: string` added to `HookEntry`). This task **adds**
`lib/guardrails.ts` and its test file, and **modifies** the existing
`plugins/newton/scripts/plan-status.ts` and
`plugins/newton/tests/status.test.ts`.

`guardrails.ts` does **not** write regenerated script content — it
cannot invent what a guard rail should check. It only (a) detects
which `script:` hook entries point into that plan's guard-rail
directory and are missing on disk, surfacing each one's `check:`
sentence for the calling skill/human to act on, and (b) deletes the
whole per-plan guard-rail directory on the overview's `done`
transition.

**Interfaces (consumed):**

```ts
// plugins/newton/scripts/lib/paths.ts (Task 1). This task assumes the
// export is named and shaped exactly like this; if Task 1's actual
// export differs, fix the import name here to match it exactly —
// nothing else in this task depends on paths.ts beyond this one call.
export function guardrailScriptsDir(projectRoot: string, planSlug: string): string;
// → absolute path to `<projectRoot>/.newton/tmp/scripts/<planSlug>`

// plugins/newton/scripts/lib/types.ts (Task 2 adds `check`):
export interface HookEntry { uses: string; continue_on_error: boolean; check?: string }
```

**Interfaces (produced), `plugins/newton/scripts/lib/guardrails.ts`:**

```ts
export class GuardrailError extends Error {}

export interface MissingGuardrail {
  uses: string;        // original "script:<path>" hook.uses value
  scriptPath: string;  // absolute path that was checked and is missing
  check: string;       // the hook's check: sentence, for regeneration
}

export function findMissingGuardrails(
  projectRoot: string,
  planSlug: string,
  hooks: readonly HookEntry[],
): MissingGuardrail[];

export function cleanupGuardrailScripts(projectRoot: string, planSlug: string): void;
```

`findMissingGuardrails` walks `hooks`, keeps only entries whose `uses`
starts with `script:`, resolves that path against `projectRoot`, and
keeps only paths that fall inside `guardrailScriptsDir(projectRoot,
planSlug)` (everything else — `skill:` entries, or `script:` entries
pointing elsewhere in the repo — is not a generated guard rail and is
skipped). Of those, any that exist on disk are skipped. Any that are
missing and carry `hook.check` become a `MissingGuardrail`. Any that
are missing and carry no `check` (or an empty one) throw
`GuardrailError` — per the overview's Error Handling section, a
`script:` guard-rail entry with no `check:` line is a lint-time
failure, so reaching this function without one is a contract
violation, not a normal runtime state. `cleanupGuardrailScripts` calls
`rmSync(guardrailScriptsDir(...), { recursive: true, force: true })`
— `force: true` makes it a no-op, not a throw, when the directory was
never created or already removed.

**How `plan-status.ts` calls the cleanup function:** `main()` already
loads `plan = loadPlanDir(dir)` before building `updates`, and
`plan.overview.plan` is the plan slug. After the existing `for (const
u of updates)` loop finishes writing every file to disk — not before
it — add:

```ts
if (kind === 'overview' && statusOf(updates[0]) === 'done') {
  cleanupGuardrailScripts(process.cwd(), plan.overview.plan);
}
```

**Why after the write loop, not before:** `transitionOverview`
succeeding only means the *in-memory* `FileUpdate` has `status: done`
in its content — the transition is not real until `writeFileSync`
durably lands it. If cleanup ran between `transitionOverview` and the
write loop, and the write then threw (disk full, permissions), the
guard rails for a plan that is still `ready`/`in_progress` on disk
would already be deleted. Running cleanup after the loop means it only
fires once `done` is actually persisted. `process.cwd()` is used as
`projectRoot`, matching the existing convention in this codebase
(`lint-plan.ts`'s `--root` defaults to `process.cwd()`); `plan-status.ts`
takes no `--root` flag and this task does not add one. `kind ===
'overview'` guards against the task-transition branch, which has no
`updates[0]` guaranteed to be an overview update; checking
`statusOf(updates[0]) === 'done'` (rather than re-parsing `rest`,
which is out of scope inside the `else` branch) reuses the file's own
`statusOf` helper against the update that was just written.

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/guardrails.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findMissingGuardrails, cleanupGuardrailScripts, GuardrailError } from '../scripts/lib/guardrails.ts';
import { guardrailScriptsDir } from '../scripts/lib/paths.ts';
import type { HookEntry } from '../scripts/lib/types.ts';

function freshProject(): string {
  return mkdtempSync(join(tmpdir(), 'newton-guardrails-'));
}

function hook(uses: string, check?: string): HookEntry {
  return check === undefined
    ? { uses, continue_on_error: false }
    : { uses, continue_on_error: false, check };
}

test('findMissingGuardrails ignores skill: hook entries', () => {
  const root = freshProject();
  assert.deepEqual(findMissingGuardrails(root, 'demo', [hook('skill:newton:plan')]), []);
});

test('findMissingGuardrails ignores script: entries outside the guard-rail dir', () => {
  const root = freshProject();
  const found = findMissingGuardrails(root, 'demo', [hook('script:scripts/other.ts', 'checks other things')]);
  assert.deepEqual(found, []);
});

test('findMissingGuardrails skips a guard-rail script that already exists on disk', () => {
  const root = freshProject();
  const dir = guardrailScriptsDir(root, 'demo');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'check-migrations.ts'), '// present\n');
  const found = findMissingGuardrails(root, 'demo', [
    hook('script:.newton/tmp/scripts/demo/check-migrations.ts', 'migrations table has no pending rows'),
  ]);
  assert.deepEqual(found, []);
});

test('findMissingGuardrails reports a missing in-dir script with its check sentence', () => {
  const root = freshProject();
  const found = findMissingGuardrails(root, 'demo', [
    hook('script:.newton/tmp/scripts/demo/check-migrations.ts', 'migrations table has no pending rows'),
  ]);
  assert.equal(found.length, 1);
  assert.equal(found[0].uses, 'script:.newton/tmp/scripts/demo/check-migrations.ts');
  assert.equal(found[0].scriptPath, join(guardrailScriptsDir(root, 'demo'), 'check-migrations.ts'));
  assert.equal(found[0].check, 'migrations table has no pending rows');
});

test('findMissingGuardrails throws GuardrailError when a missing in-dir script has no check line', () => {
  const root = freshProject();
  assert.throws(
    () => findMissingGuardrails(root, 'demo', [hook('script:.newton/tmp/scripts/demo/check-migrations.ts')]),
    GuardrailError,
  );
});

test('cleanupGuardrailScripts removes the whole per-plan guard-rail directory', () => {
  const root = freshProject();
  const dir = guardrailScriptsDir(root, 'demo');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'check-migrations.ts'), '// present\n');
  cleanupGuardrailScripts(root, 'demo');
  assert.equal(existsSync(dir), false);
});

test('cleanupGuardrailScripts does not throw when the directory never existed', () => {
  const root = freshProject();
  assert.doesNotThrow(() => cleanupGuardrailScripts(root, 'never-generated'));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/guardrails.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` (`lib/guardrails.ts` does not
exist yet).

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/guardrails.ts`**

```ts
import { existsSync, rmSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { guardrailScriptsDir } from './paths.ts';
import type { HookEntry } from './types.ts';

export class GuardrailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuardrailError';
  }
}

export interface MissingGuardrail {
  uses: string;
  scriptPath: string;
  check: string;
}

const SCRIPT_PREFIX = 'script:';

function insideDir(dir: string, target: string): boolean {
  const rel = relative(dir, target);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

export function findMissingGuardrails(
  projectRoot: string,
  planSlug: string,
  hooks: readonly HookEntry[],
): MissingGuardrail[] {
  const dir = guardrailScriptsDir(projectRoot, planSlug);
  const missing: MissingGuardrail[] = [];
  for (const hook of hooks) {
    if (!hook.uses.startsWith(SCRIPT_PREFIX)) continue;
    const scriptPath = resolve(projectRoot, hook.uses.slice(SCRIPT_PREFIX.length));
    if (!insideDir(dir, scriptPath)) continue;
    if (existsSync(scriptPath)) continue;
    if (hook.check === undefined || hook.check.trim() === '') {
      throw new GuardrailError(
        `guard-rail hook "${hook.uses}" is missing at ${scriptPath} but has no "check:" line to regenerate from`,
      );
    }
    missing.push({ uses: hook.uses, scriptPath, check: hook.check });
  }
  return missing;
}

export function cleanupGuardrailScripts(projectRoot: string, planSlug: string): void {
  rmSync(guardrailScriptsDir(projectRoot, planSlug), { recursive: true, force: true });
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/guardrails.test.ts`
Expected: PASS — all 7 tests, 0 failures.

- [ ] **Step 5: Extend `plugins/newton/tests/status.test.ts`**

Add `mkdirSync, existsSync` to the existing `node:fs` import (currently
`{ execFileSync }` is from `node:child_process` and `{ mkdtempSync,
writeFileSync, readFileSync }` from `node:fs`):

```ts
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
```

Append these two tests at the end of the file (after the existing
`'CLI exits 1 on illegal transitions and 2 on usage errors'` test):

```ts
test('CLI overview done transition deletes the guard-rail scripts directory for that plan slug', () => {
  const dir = planWith({ t1: 'done', t2: 'done', t3: 'done', t4: 'done' }, 'in_progress');
  const projectRoot = mkdtempSync(join(tmpdir(), 'newton-guardrail-cwd-'));
  const guardDir = join(projectRoot, '.newton', 'tmp', 'scripts', 'demo');
  mkdirSync(guardDir, { recursive: true });
  writeFileSync(join(guardDir, 'check-migrations.ts'), '// guard rail\n');

  execFileSync(process.execPath, [CLI, dir, 'overview', 'done'], { encoding: 'utf8', cwd: projectRoot });

  assert.equal(existsSync(guardDir), false);
});

test('CLI overview transition other than done leaves any guard-rail scripts directory untouched', () => {
  const dir = planWith({ t1: 'pending', t2: 'pending', t3: 'pending', t4: 'pending' }, 'ready');
  const projectRoot = mkdtempSync(join(tmpdir(), 'newton-guardrail-cwd-'));
  const guardDir = join(projectRoot, '.newton', 'tmp', 'scripts', 'demo');
  mkdirSync(guardDir, { recursive: true });
  writeFileSync(join(guardDir, 'check-migrations.ts'), '// guard rail\n');

  execFileSync(process.execPath, [CLI, dir, 'overview', 'in_progress'], { encoding: 'utf8', cwd: projectRoot });

  assert.equal(existsSync(guardDir), true);
});
```

`tmpdir` is already imported from `node:os` and `join` from
`node:path` earlier in the file; no new imports beyond `mkdirSync,
existsSync` are needed.

- [ ] **Step 6: Run tests to verify the new one fails**

Run: `node --test plugins/newton/tests/status.test.ts`
Expected: the `'CLI overview done transition deletes the guard-rail
scripts directory for that plan slug'` test FAILS (`plan-status.ts`
does not call any cleanup yet, so `guardDir` still exists). The
`'... leaves any guard-rail scripts directory untouched'` test already
PASSES (nothing deletes anything yet). Every pre-existing test in the
file still PASSES.

- [ ] **Step 7: Wire cleanup into `plugins/newton/scripts/plan-status.ts`**

Replace the full file with:

```ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
import { PLAN_STATUSES, TASK_STATUSES, type PlanStatus, type TaskStatus } from './lib/types.ts';
import { transitionTask, transitionOverview, StatusError, type FileUpdate } from './lib/status.ts';
import { cleanupGuardrailScripts } from './lib/guardrails.ts';

const USAGE =
  'usage: plan-status.ts <plan-dir> task <number> <status>\n' +
  '       plan-status.ts <plan-dir> overview <status>\n';

function statusOf(update: FileUpdate): string {
  const m = /^status: (.+)$/m.exec(update.content);
  return m === null ? 'unknown' : m[1];
}

export function main(argv: string[]): number {
  const [dir, kind, ...rest] = argv;
  if (dir === undefined || (kind !== 'task' && kind !== 'overview')) {
    process.stderr.write(USAGE);
    return 2;
  }
  try {
    const plan = loadPlanDir(dir);
    let updates: FileUpdate[];
    if (kind === 'task') {
      const [numberArg, statusArg, ...extra] = rest;
      const taskNumber = Number(numberArg);
      if (!Number.isInteger(taskNumber) || statusArg === undefined || extra.length > 0 ||
          !(TASK_STATUSES as readonly string[]).includes(statusArg)) {
        process.stderr.write(USAGE);
        return 2;
      }
      updates = transitionTask(plan, taskNumber, statusArg as TaskStatus);
    } else {
      const [statusArg, ...extra] = rest;
      if (statusArg === undefined || extra.length > 0 ||
          !(PLAN_STATUSES as readonly string[]).includes(statusArg)) {
        process.stderr.write(USAGE);
        return 2;
      }
      updates = [transitionOverview(plan, statusArg as PlanStatus)];
    }
    for (const u of updates) {
      writeFileSync(join(dir, u.file), u.content);
      process.stdout.write(`updated ${u.file}: status ${statusOf(u)}\n`);
    }
    if (kind === 'overview' && statusOf(updates[0]) === 'done') {
      cleanupGuardrailScripts(process.cwd(), plan.overview.plan);
    }
    return 0;
  } catch (e) {
    if (e instanceof PlanValidationError || e instanceof StatusError) {
      process.stderr.write(`${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
```

The only change from the previous version: the new `cleanupGuardrailScripts`
import, and the `if (kind === 'overview' && ...)` block inserted between
the `for` loop and `return 0;`. Everything else — argument parsing,
error handling, exit codes — is byte-identical.

- [ ] **Step 8: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/status.test.ts`
Expected: PASS — all tests, 0 failures. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 9: Commit**

```bash
git add plugins/newton/scripts/lib/guardrails.ts plugins/newton/scripts/plan-status.ts plugins/newton/tests/guardrails.test.ts plugins/newton/tests/status.test.ts
git commit -m "$(cat <<'EOF'
feat: add guard-rail regeneration detection and done-transition cleanup

lib/guardrails.ts surfaces missing script: hooks under a plan's
.newton/tmp/scripts/<slug>/ directory along with their check: sentence
for regeneration, and deletes that whole directory once plan-status.ts
durably lands the overview's done transition.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```
