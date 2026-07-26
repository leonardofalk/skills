---
task: 11
slug: e2e-verification
requires: [9, 10]
status: done
files:
  - plugins/newton/tests/e2e-lifecycle.test.ts
  - plugins/newton/tests/e2e-server.test.ts
---

# Task Eleven — E2E Verification

Read `000-overview.md` first.

## Interfaces

This task adds no library code — it only extends two existing e2e
test files and runs a final verification sweep. What it relies on,
already delivered by earlier tasks in this plan's DAG (all of 1–10
are `done` before task 11 ever runs, since 11 requires 9 and 10,
which transitively require 1–8):

- `plugins/newton/scripts/lib/paths.ts` (task 1):
  `guardrailScriptsDir(projectRoot, planSlug)` →
  `join(projectRoot, '.newton', 'tmp', 'scripts', planSlug)`;
  `knowledgeDbPath(projectRoot)` →
  `join(projectRoot, '.newton', 'db', 'knowledge.sqlite')`. The new
  tests build fixture paths by hand using these exact same segments
  so a drift in either builder's output shows up as a fixture/lib
  mismatch, not a silent pass.
- `plugins/newton/scripts/lib/types.ts` (task 2): `HookEntry { uses:
  string; continue_on_error: boolean; check?: string }` with `uses`
  matching `^(skill|script):.+$` — `PhaseHooks` has exactly the four
  flat keys `before_plan`, `after_plan`, `before_work`, `after_work`.
  The new lifecycle test's overview frontmatter is built against this
  exact shape.
- `lint-plan.ts`, `plan-status.ts`, `plan-waves.ts` CLIs (unchanged
  argument shape — each still takes an explicit plan-directory
  argument per the overview's bootstrap constraint): reused exactly
  as the existing `e2e-lifecycle.test.ts` tests already call them
  (`run('lint-plan.ts', [dir])`,
  `run('plan-status.ts', [dir, 'overview', 'approved'])`,
  `run('plan-waves.ts', [dir, '--next'])`).
- Decision 7 / task 4 (`guardrail-lifecycle`)'s stated scope: "the
  `done` transition deletes `.newton/tmp/scripts/<plan-slug>/`",
  wired into `plan-status.ts`. The new lifecycle test asserts this
  directly: the guard-rail scripts directory exists after `ready`/
  `in_progress` and is gone immediately after
  `plan-status.ts <dir> overview done` returns.
- `mcp-server.ts` (task 7, `indexer-globs`): opens its store at
  `knowledgeDbPath(projectRoot)`. The new server test asserts the
  file lands at `.newton/db/knowledge.sqlite` under the spawned
  process's `cwd` and that the pre-migration `.newton/knowledge.db`
  path is never (re)created.

Final sweep commands (exact, run from the repo root, not inside any
test file):

```bash
make test
make validate
grep -n '\.newton/specs' README.md
grep -n '\.newton/config\.json' README.md
grep -n '\.newton/tmp/scripts' README.md
grep -n '\.newton/db/knowledge\.sqlite' README.md
grep -n -E 'before_plan|after_plan|before_work|after_work' README.md
grep -n -E '\.ai/specs|newton\.yml|\.newton/knowledge\.db|before_write|after_write|before_task|after_task' README.md
```

## Steps

- [ ] **Step 1: Write the new `e2e-lifecycle.test.ts` test.**

  Add `mkdirSync`, `existsSync`, `chmodSync` to the existing
  `node:fs` import line (currently `mkdtempSync, writeFileSync,
  readFileSync`), then append this helper and test:

  ```ts
  function buildHookedPlan(): { root: string; dir: string; scriptsDir: string } {
    const root = mkdtempSync(join(tmpdir(), 'newton-e2e-'));
    const slug = 'e2e-hooked';
    const dir = join(root, '.newton', 'specs', slug);
    mkdirSync(dir, { recursive: true });
    const scriptsDir = join(root, '.newton', 'tmp', 'scripts', slug);
    mkdirSync(scriptsDir, { recursive: true });
    const guardScript = join(scriptsDir, 'guard.sh');
    writeFileSync(guardScript, '#!/bin/sh\necho guard-rail-ok\nexit 0\n');
    chmodSync(guardScript, 0o755);
    writeFileSync(join(dir, '000-overview.md'),
      '---\n' +
      `plan: ${slug}\n` +
      'created: 2026-07-22\n' +
      'status: draft\n' +
      'tasks: 1\n' +
      'hooks:\n' +
      '  before_plan:\n' +
      `    - uses: script:${guardScript}\n` +
      '      check: guard rail passes before planning starts\n' +
      '  after_plan:\n' +
      '    - uses: skill:report-plan-done\n' +
      '  before_work:\n' +
      `    - uses: script:${guardScript}\n` +
      '      check: guard rail passes before work starts\n' +
      '  after_work:\n' +
      '    - uses: skill:report-work-done\n' +
      '---\n# E2E Hooked\n');
    writeFileSync(join(dir, '001-alpha.md'),
      '---\ntask: 1\nslug: alpha\nrequires: []\nstatus: pending\nfiles:\n  - out/alpha.ts\n---\n# T1\n');
    return { root, dir, scriptsDir };
  }

  test('hooked plan under .newton/specs walks lifecycle and cleans up guard rails on done', () => {
    const { dir, scriptsDir } = buildHookedPlan();
    assert.match(run('lint-plan.ts', [dir]), /plan lint: OK/);
    assert.equal(existsSync(scriptsDir), true);
    run('plan-status.ts', [dir, 'overview', 'approved']);
    run('plan-status.ts', [dir, 'overview', 'ready']);
    run('plan-status.ts', [dir, 'overview', 'in_progress']);
    assert.deepEqual(JSON.parse(run('plan-waves.ts', [dir, '--next'])).next, [1]);
    run('plan-status.ts', [dir, 'task', '1', 'in_progress']);
    run('plan-status.ts', [dir, 'task', '1', 'done']);
    assert.deepEqual(JSON.parse(run('plan-waves.ts', [dir, '--next'])).next, []);
    assert.equal(existsSync(scriptsDir), true, 'guard-rail scripts must survive until the done transition');
    run('plan-status.ts', [dir, 'overview', 'done']);
    assert.match(readFileSync(join(dir, '000-overview.md'), 'utf8'), /status: done/);
    assert.equal(existsSync(scriptsDir), false, 'guard-rail scripts must be removed once the plan reaches done');
  });
  ```

- [ ] **Step 2: Run just this test and confirm it passes on the first
  run.** This is a verification task, not new-feature TDD: everything
  it exercises (`guardrailScriptsDir`, the flat hook vocabulary, the
  `done`-transition cleanup) was already implemented and committed by
  task 4 and task 2, both of which are `done` long before task 11
  runs in wave 6. There is no separate "implement" step here.

  ```bash
  node --test --test-name-pattern 'hooked plan under .newton/specs' plugins/newton/tests/e2e-lifecycle.test.ts
  ```

  Expected:

  ```
  ℹ tests 1
  ℹ pass 1
  ℹ fail 0
  ```

  If it fails instead, the defect is in the earlier task's
  implementation (`lib/guardrails.ts`'s done-cleanup or `lib/plan.ts`'s
  hook parsing), not in this test — per the repo's
  fix-implementation-not-tests rule, go fix the named lib module and
  re-run; do not loosen the assertions above to make it pass.

- [ ] **Step 3: Run the full `e2e-lifecycle.test.ts` file to confirm
  no regression against the three pre-existing tests.**

  ```bash
  node --test plugins/newton/tests/e2e-lifecycle.test.ts
  ```

  Expected: `ℹ tests 4`, `ℹ pass 4`, `ℹ fail 0` (the three original
  tests — happy path, failure/cascade, poisoned-plan lint — plus the
  new one).

- [ ] **Step 4: Commit.**

  ```bash
  git add plugins/newton/tests/e2e-lifecycle.test.ts
  git commit -m "test: e2e-verify hooked .newton/specs lifecycle and guard-rail cleanup

  Extend e2e-lifecycle.test.ts with a plan rooted under a temp
  .newton/specs/<slug>/ directory, hooks at all four phase points
  (a real passing script: entry at before_plan and before_work),
  walked draft -> approved -> ready -> in_progress -> done, asserting
  the guard-rail scripts directory is removed on the done transition.

  Co-authored-by: Claude Sonnet 5 <noreply@anthropic.com>"
  ```

- [ ] **Step 5: Write the new `e2e-server.test.ts` test.**

  Add `existsSync` to the existing `node:fs` import line (currently
  `mkdtempSync, writeFileSync, mkdirSync`), then append:

  ```ts
  test('mcp-server opens its database at .newton/db/knowledge.sqlite under the fixture root, not the old .newton/knowledge.db path', async () => {
    const root = fixtureRoot();
    const server = startServer(root);
    const statusRes = await server.call('tools/call', { name: 'status', arguments: {} });
    assert.equal((statusRes.result as { isError: boolean }).isError, false);
    assert.equal(
      existsSync(join(root, '.newton', 'db', 'knowledge.sqlite')),
      true,
      'expected .newton/db/knowledge.sqlite to exist once the store is opened',
    );
    assert.equal(
      existsSync(join(root, '.newton', 'knowledge.db')),
      false,
      'the pre-migration .newton/knowledge.db path must not be (re)created',
    );
    await server.stop();
  });
  ```

- [ ] **Step 6: Run just this test and confirm it passes on the first
  run.** Same reasoning as Step 2: `mcp-server.ts`'s new DB path is
  task 7's already-committed work, not something this task
  implements.

  ```bash
  node --test --test-name-pattern 'mcp-server opens its database at' plugins/newton/tests/e2e-server.test.ts
  ```

  Expected:

  ```
  ℹ tests 1
  ℹ pass 1
  ℹ fail 0
  ```

  If it fails, the defect is in `reindex.ts`/`mcp-server.ts`'s store-
  open call (task 7) — fix the DB path there, not the assertions
  above.

- [ ] **Step 7: Run the full `e2e-server.test.ts` file to confirm no
  regression against the six pre-existing tests.**

  ```bash
  node --test plugins/newton/tests/e2e-server.test.ts
  ```

  Expected: `ℹ tests 7`, `ℹ pass 7`, `ℹ fail 0`.

- [ ] **Step 8: Commit.**

  ```bash
  git add plugins/newton/tests/e2e-server.test.ts
  git commit -m "test: e2e-verify mcp-server opens .newton/db/knowledge.sqlite

  Assert the spawned mcp-server.ts subprocess creates its store at
  the new .newton/db/knowledge.sqlite path under the fixture root and
  never recreates the pre-migration .newton/knowledge.db file.

  Co-authored-by: Claude Sonnet 5 <noreply@anthropic.com>"
  ```

- [ ] **Step 9: Run the full suite with coverage gate — the plan-wide
  regression check.**

  ```bash
  make test
  ```

  Expected: the process exits `0`; the TAP summary's final tally
  shows `ℹ fail 0`; the coverage report's `all files` row shows both
  the `% Lines` and `% Funcs` columns at `95.00` or higher over
  `plugins/newton/scripts/lib/**` (the exact test count varies across
  tasks 1–11's additions, so do not hard-fail on a specific `tests N`
  number — only on `fail 0` and the two coverage columns clearing
  95).

- [ ] **Step 10: Run manifest validation — a regression check, since
  this plan never touches any manifest.**

  ```bash
  make validate
  ```

  Expected: exits `0`; final line printed is exactly:

  ```
  All manifests valid.
  ```

- [ ] **Step 11: Sweep the rewritten README for every path/command
  claim this plan changed.** Each of these five greps must return at
  least one matching line (non-empty output, exit `0`):

  ```bash
  grep -n '\.newton/specs' README.md
  grep -n '\.newton/config\.json' README.md
  grep -n '\.newton/tmp/scripts' README.md
  grep -n '\.newton/db/knowledge\.sqlite' README.md
  grep -n -E 'before_plan|after_plan|before_work|after_work' README.md
  ```

  For each, read the matched line(s) and confirm the surrounding
  sentence states the new value as current fact (not "will become" or
  "is planned"), matching this plan's decisions 1, 3, 4, and 12 and
  the four-point hook vocabulary from decision 4.

- [ ] **Step 12: Sweep the README for stale pre-migration references.**

  ```bash
  grep -n -E '\.ai/specs|newton\.yml|\.newton/knowledge\.db|before_write|after_write|before_task|after_task' README.md
  ```

  Expected: either no output at all (grep exits `1`, meaning zero
  matches), or — the only tolerated case — every matched line sits
  inside a paragraph explicitly documenting the legacy `.ai/specs`
  archive (per this plan's Migration & Compatibility section: "the
  five `.ai/specs/*` plan directories stay in git as read-only
  history"). Read every matched line by hand: if any stale reference
  appears outside that legacy-archive note — e.g. a live instruction
  still telling the reader to run `/newton:brainstorm` against
  `.ai/specs/`, or the Quickstart Walkthrough still using
  `before_write`/`before_task` — task 10 (`docs-and-rules`) has a gap;
  do not edit README.md from this task to paper over it, report the
  exact line number and text found instead.
