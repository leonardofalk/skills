---
task: 1
slug: remove-context-monitor
requires: []
status: pending
effort: low
files:
  - plugins/newton/hooks/hooks.json
  - plugins/newton/scripts/context-estimate.ts
  - plugins/newton/tests/context-estimate.test.ts
  - plugins/newton/scripts/lib/config.ts
  - plugins/newton/tests/config.test.ts
  - README.md
---

# Task One — Remove context monitor hook

Read `000-overview.md` first.

## Interfaces

This task has `requires: []` and there is no task 2 or later in this
plan, so nothing downstream depends on what this task removes — the
whole point of the task is to make this public surface disappear:

- The `context_monitor: { warn_at: number }` field on the
  `NewtonConfig` interface in `plugins/newton/scripts/lib/config.ts`.
- The `ASSUMED_CONTEXT_WINDOW_TOKENS`, `BYTES_PER_TOKEN_ESTIMATE`,
  `estimateTranscript`, and `main` exports of
  `plugins/newton/scripts/context-estimate.ts`.
- The `PostToolUse` key in `plugins/newton/hooks/hooks.json`.

A grep across the live (non-`.ai/specs`) codebase before this plan
was written confirmed nothing outside the six files listed in this
task's `files:` list imports or references any of the above — the
only other hit was the hyphenated prose phrase "context-monitor" in
this plan's own `000-overview.md`, which is documentation about this
task, not code, and is not touched by it. Step 13 below re-runs that
same grep after the edits to confirm the surface is fully gone.

## Steps

- [ ] **Step 1: Run the test suite and capture the baseline pass
  count.** Run:

  ```
  make test
  ```

  Expected tail of the output:

  ```
  ℹ tests 287
  ℹ pass 287
  ℹ fail 0
  ```

  and, in the coverage table printed by the same command, the
  `config.ts` row currently reads:

  ```
  ℹ     config.ts        | 100.00 |   100.00 |  100.00 |
  ```

- [ ] **Step 2: Delete the dead hook script and its test.** Run:

  ```
  rm plugins/newton/scripts/context-estimate.ts
  rm plugins/newton/tests/context-estimate.test.ts
  ```

- [ ] **Step 3: Remove the `PostToolUse` key from
  `plugins/newton/hooks/hooks.json`, leaving `SessionStart`
  untouched.** Before (current full file contents):

  ```json
  {
    "hooks": {
      "PostToolUse": [
        {
          "matcher": "*",
          "hooks": [
            {
              "type": "command",
              "command": "node ${CLAUDE_PLUGIN_ROOT}/scripts/context-estimate.ts"
            }
          ]
        }
      ],
      "SessionStart": [
        {
          "matcher": "*",
          "hooks": [
            {
              "type": "command",
              "command": "node ${CLAUDE_PLUGIN_ROOT}/scripts/session-start.ts"
            }
          ]
        }
      ]
    }
  }
  ```

  After (full file contents):

  ```json
  {
    "hooks": {
      "SessionStart": [
        {
          "matcher": "*",
          "hooks": [
            {
              "type": "command",
              "command": "node ${CLAUDE_PLUGIN_ROOT}/scripts/session-start.ts"
            }
          ]
        }
      ]
    }
  }
  ```

- [ ] **Step 4: Remove the `context_monitor` field from the
  `NewtonConfig` interface in `plugins/newton/scripts/lib/config.ts`.**
  Before:

  ```ts
  export interface NewtonConfig {
    plan: { task_size: { warn_kb: number; fail_kb: number }; rewrite_attempts: number };
    work: { commit_per_task: boolean };
    context_monitor: { warn_at: number };
    hooks: HooksConfig;
    knowledge: KnowledgeConfig;
  }
  ```

  After:

  ```ts
  export interface NewtonConfig {
    plan: { task_size: { warn_kb: number; fail_kb: number }; rewrite_attempts: number };
    work: { commit_per_task: boolean };
    hooks: HooksConfig;
    knowledge: KnowledgeConfig;
  }
  ```

- [ ] **Step 5: Remove `context_monitor` from `defaultConfig()` in
  the same file.** Before:

  ```ts
  export function defaultConfig(): NewtonConfig {
    return {
      plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 },
      work: { commit_per_task: true },
      context_monitor: { warn_at: 0.5 },
      hooks: { before_plan: [], after_plan: [], before_work: [], after_work: [] },
  ```

  After:

  ```ts
  export function defaultConfig(): NewtonConfig {
    return {
      plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 },
      work: { commit_per_task: true },
      hooks: { before_plan: [], after_plan: [], before_work: [], after_work: [] },
  ```

- [ ] **Step 6: Remove `'context_monitor'` from the top-level
  `checkKeys` allow-list inside `mergeConfig`.** Before:

  ```ts
  checkKeys(data, ['plan', 'work', 'context_monitor', 'hooks', 'knowledge'], '');
  ```

  After:

  ```ts
  checkKeys(data, ['plan', 'work', 'hooks', 'knowledge'], '');
  ```

- [ ] **Step 7: Delete the whole `context_monitor` validation block
  from `mergeConfig`, between the `work` block and the `hooks` merge
  line.** Before:

  ```ts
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
  ```

  After:

  ```ts
    if (data.work !== undefined) {
      const work = requireMap(data.work, 'work');
      checkKeys(work, ['commit_per_task'], 'work: ');
      if (work.commit_per_task !== undefined) {
        if (typeof work.commit_per_task !== 'boolean') throw new ConfigError('commit_per_task must be a boolean');
        config.work.commit_per_task = work.commit_per_task;
      }
    }

    if (data.hooks !== undefined) config.hooks = mergeHooks(data.hooks, config.hooks);
  ```

- [ ] **Step 8a: In `plugins/newton/tests/config.test.ts`, remove
  `context_monitor` from the first fixture (the `defaultConfig`
  test).** Before:

  ```ts
      plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 },
      work: { commit_per_task: true },
      context_monitor: { warn_at: 0.5 },
      hooks: { before_plan: [], after_plan: [], before_work: [], after_work: [] },
  ```

  After:

  ```ts
      plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 },
      work: { commit_per_task: true },
      hooks: { before_plan: [], after_plan: [], before_work: [], after_work: [] },
  ```

- [ ] **Step 8b: Remove `context_monitor` from the second fixture
  (the `mergeConfig accepts a full valid map` test).** Before:

  ```ts
      plan: { task_size: { warn_kb: 4, fail_kb: 8 }, rewrite_attempts: 1 },
      work: { commit_per_task: false },
      context_monitor: { warn_at: 0.8 },
      hooks: {
  ```

  After:

  ```ts
      plan: { task_size: { warn_kb: 4, fail_kb: 8 }, rewrite_attempts: 1 },
      work: { commit_per_task: false },
      hooks: {
  ```

- [ ] **Step 8c: Remove the corresponding assertion further down in
  the same test.** Before:

  ```ts
    assert.equal(cfg.plan.rewrite_attempts, 1);
    assert.equal(cfg.work.commit_per_task, false);
    assert.equal(cfg.context_monitor.warn_at, 0.8);
    assert.deepEqual(cfg.hooks.before_plan, [
  ```

  After:

  ```ts
    assert.equal(cfg.plan.rewrite_attempts, 1);
    assert.equal(cfg.work.commit_per_task, false);
    assert.deepEqual(cfg.hooks.before_plan, [
  ```

- [ ] **Step 8d: Remove the two `warn_at` bounds rows from the
  `badCases` invalid-input table.** Before:

  ```ts
    ['bad commit_per_task', { work: { commit_per_task: 'yes' } }, /commit_per_task must be a boolean/],
    ['warn_at zero', { context_monitor: { warn_at: 0 } }, /warn_at must be a number in \(0, 1\]/],
    ['warn_at above one', { context_monitor: { warn_at: 1.5 } }, /warn_at must be a number in \(0, 1\]/],
    ['non-map section', { work: 3 }, /work must be a map/],
  ```

  After:

  ```ts
    ['bad commit_per_task', { work: { commit_per_task: 'yes' } }, /commit_per_task must be a boolean/],
    ['non-map section', { work: 3 }, /work must be a map/],
  ```

  This removes all 5 `context_monitor`/`warn_at` occurrences in the
  file (two fixtures, one assertion, two `badCases` rows).

- [ ] **Step 9: Run the test suite again and confirm the new
  expected pass count.** Run:

  ```
  make test
  ```

  Expected tail of the output:

  ```
  ℹ tests 281
  ℹ pass 281
  ℹ fail 0
  ```

  281 is 287 (the Step 1 baseline) minus 4 (the deleted
  `context-estimate.test.ts` file's four `test(...)` cases) minus 2
  (the `badCases` rows removed in Step 8d).

- [ ] **Step 10: Confirm the ≥95% line/function coverage gate on
  `config.ts` still holds after removing the `context_monitor`
  branch.** In the same `make test` output from Step 9, the coverage
  table row for `config.ts` must read:

  ```
  ℹ     config.ts        | 100.00 |   100.00 |  100.00 |
  ```

  with no filenames in the "uncovered lines" column. This must match
  exactly (not just clear the 95% floor) — the Step 1 baseline was
  also 100.00/100.00/100.00, so deleting the branch and its tests
  together must not have left any new gap.

- [ ] **Step 11: Remove the `context_monitor` line from the
  documented default `.newton/config.json` block in `README.md`.**
  Before:

  ```
    "work": { "commit_per_task": true },
    "context_monitor": { "warn_at": 0.5 },
    "hooks": {
  ```

  After:

  ```
    "work": { "commit_per_task": true },
    "hooks": {
  ```

- [ ] **Step 12: Fix the `README.md` prose line describing
  project-level settings so it still reads grammatically after
  dropping the "context-monitor threshold, " phrase.** Before:

  ```
  commit-per-task, context-monitor threshold, hook tiers, and
  ```

  After:

  ```
  commit-per-task, hook tiers, and
  ```

  (The full sentence becomes: "Project-level settings live in
  `.newton/config.json` at the consuming project's root (size
  budgets, rewrite attempts, commit-per-task, hook tiers, and
  knowledge-corpus glob control).")

- [ ] **Step 13: Confirm no stray references remain in the live
  codebase.** Run:

  ```
  grep -rn "context_monitor\|context-monitor\|context-estimate\|PostToolUse" plugins/newton README.md
  ```

  Expected output: nothing (empty output, non-zero exit code). This
  scope deliberately excludes `.newton/specs/`, so this plan's own
  `000-overview.md` (which still names the plan slug
  `remove-context-monitor` and discusses "context-monitor" in prose)
  is untouched and does not trigger a false failure.

- [ ] **Step 14: Stage exactly this task's files and commit.** Run:

  ```
  git add plugins/newton/hooks/hooks.json plugins/newton/scripts/context-estimate.ts plugins/newton/tests/context-estimate.test.ts plugins/newton/scripts/lib/config.ts plugins/newton/tests/config.test.ts README.md
  ```

  `git status` should show the two `context-estimate*` paths as
  deleted and the other four as modified. `refactor` is the right
  type here (not `chore`): the change removes source-level logic —
  a validated config branch and its hook wiring — not just build or
  tooling housekeeping. Commit with:

  ```
  git commit -m "$(cat <<'EOF'
  refactor: remove the context-monitor advisory hook

  Delete context-estimate.ts, its test, its PostToolUse hook wiring,
  and its context_monitor config schema/validation. The estimator
  relied on a hardcoded 200,000-token window assumption with no way
  to detect an active extended-context (1M) session, so it produced
  false "context exhausted" warnings on exactly the sessions where
  they mattered least.

  Co-authored-by: Claude Sonnet 5 <noreply@anthropic.com>
  EOF
  )"
  ```
