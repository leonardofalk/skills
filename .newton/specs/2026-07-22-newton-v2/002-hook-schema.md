---
task: 2
slug: hook-schema
requires: []
status: done
files:
  - plugins/newton/scripts/lib/types.ts
  - plugins/newton/scripts/lib/plan.ts
  - plugins/newton/tests/plan-model.test.ts
---

# Task Two — Hook Schema

Read `000-overview.md` first.

## Interfaces

New shapes in `plugins/newton/scripts/lib/types.ts` (decision 4 —
exactly four flat phase-level points, matching the `hooks:` block in
the overview's `.newton/config.json` full-defaults example exactly):

```ts
export interface HookEntry { uses: string; continue_on_error: boolean; check?: string }
export interface PhaseHooks {
  before_plan: HookEntry[];
  after_plan: HookEntry[];
  before_work: HookEntry[];
  after_work: HookEntry[];
}
```

`check` is optional, a string when present (decision 7's
regeneration contract — consumed by task 4's `guardrails.ts` and
task 6's `hook-runner.ts`, not by this task).

`OverviewFrontmatter.hooks: PhaseHooks` (unchanged field name/type
reference; only `PhaseHooks`'s own shape changes) — tasks 3, 4, and 6
import `HookEntry`/`PhaseHooks` from `types.ts` by these exact names;
do not rename them.

Migration error strings (exact, asserted verbatim by tests — task 9
also greps these substrings when updating skill docs):

- `hooks: "before_write" is now "before_plan"`
- `hooks: "after_write" is now "after_plan"`
- `hooks: "before_task" was deleted, not renamed — per-task hooks no longer exist`
- `hooks: "after_task" was deleted, not renamed — per-task hooks no longer exist`

Any other unrecognized key under `hooks:` still gets the generic
`hooks: unknown hook point "<key>"`.

## Steps

- [ ] **Step 1: Write failing tests.** In
  `plugins/newton/tests/plan-model.test.ts`, replace the three tests
  `parseOverviewFrontmatter defaults hooks to empty phase lists`,
  `parseOverviewFrontmatter parses hook entries and defaults
  continue_on_error`, and `parseOverviewFrontmatter rejects bad hooks
  shapes` with the five tests below (same file, same imports already
  present — no new imports needed).

  ```ts
  test('parseOverviewFrontmatter defaults hooks to empty flat point lists', () => {
    const ov = parseOverviewFrontmatter({ plan: 'p', created: '2026-07-19', status: 'draft', tasks: 2 }, 'o.md');
    assert.deepEqual(ov.hooks, {
      before_plan: [], after_plan: [], before_work: [], after_work: [],
    });
  });

  test('parseOverviewFrontmatter parses hook entries, check, and defaults continue_on_error', () => {
    const ov = parseOverviewFrontmatter({
      plan: 'p', created: '2026-07-19', status: 'approved', tasks: 1,
      hooks: {
        before_plan: [{ uses: 'skill:x' }, { uses: 'script:y.ts', continue_on_error: true }],
        before_work: [{ uses: 'script:.newton/tmp/scripts/p/check.ts', check: 'exit 0 if lint clean' }],
      },
    }, 'o.md');
    assert.deepEqual(ov.hooks.before_plan, [
      { uses: 'skill:x', continue_on_error: false },
      { uses: 'script:y.ts', continue_on_error: true },
    ]);
    assert.deepEqual(ov.hooks.after_plan, []);
    assert.deepEqual(ov.hooks.before_work, [
      { uses: 'script:.newton/tmp/scripts/p/check.ts', continue_on_error: false, check: 'exit 0 if lint clean' },
    ]);
    assert.deepEqual(ov.hooks.after_work, []);
  });

  test('parseOverviewFrontmatter rejects bad hooks shapes', () => {
    for (const hooks of [
      { deploy: {} },
      { on_save: [] },
      { before_plan: [{ uses: 'not-a-ref' }] },
      { before_plan: [{ uses: 'skill:x', wat: 1 }] },
      { before_plan: [{ uses: 'skill:x', check: 1 }] },
    ]) {
      assert.throws(
        () => parseOverviewFrontmatter({ plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1, hooks }, 'o.md'),
        PlanValidationError,
      );
    }
  });

  test('parseOverviewFrontmatter rejects old before_write/after_write with a migration hint', () => {
    try {
      parseOverviewFrontmatter({
        plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1,
        hooks: { before_write: [], after_write: [] },
      }, 'o.md');
      assert.fail('should have thrown');
    } catch (e) {
      assert.ok(e instanceof PlanValidationError);
      const text = e.issues.join('\n');
      assert.match(text, /hooks: "before_write" is now "before_plan"/);
      assert.match(text, /hooks: "after_write" is now "after_plan"/);
    }
  });

  test('parseOverviewFrontmatter rejects old before_task/after_task as deleted, not renamed', () => {
    try {
      parseOverviewFrontmatter({
        plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1,
        hooks: { before_task: [], after_task: [] },
      }, 'o.md');
      assert.fail('should have thrown');
    } catch (e) {
      assert.ok(e instanceof PlanValidationError);
      const text = e.issues.join('\n');
      assert.match(text, /hooks: "before_task" was deleted, not renamed — per-task hooks no longer exist/);
      assert.match(text, /hooks: "after_task" was deleted, not renamed — per-task hooks no longer exist/);
    }
  });
  ```

- [ ] **Step 2: Run and confirm RED.** From the repo root:

  ```
  node --test plugins/newton/tests/plan-model.test.ts
  ```

  Expected: 16 tests total, 4 failing (the new/changed hook tests),
  12 passing, because `plan.ts` still nests hooks under `plan`/`work`
  and rejects any top-level `before_plan`/`before_work` key as
  `hooks: unknown phase "before_plan"` (etc.) instead of accepting
  it or emitting the migration hint. Summary tail:

  ```
  ℹ tests 16
  ℹ suites 0
  ℹ pass 12
  ℹ fail 4
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ✖ failing tests:
  ✖ parseOverviewFrontmatter defaults hooks to empty flat point lists
  ✖ parseOverviewFrontmatter parses hook entries, check, and defaults continue_on_error
  ✖ parseOverviewFrontmatter rejects old before_write/after_write with a migration hint
  ✖ parseOverviewFrontmatter rejects old before_task/after_task as deleted, not renamed
  ```

  (`parseOverviewFrontmatter rejects bad hooks shapes` still passes
  at this point — every case in it already throws under the old
  code too, just for different reasons — so it is not in the failing
  list.)

- [ ] **Step 3: Implement the type change.** In
  `plugins/newton/scripts/lib/types.ts`, replace:

  ```ts
  export interface HookEntry { uses: string; continue_on_error: boolean }
  export interface PhaseHooks {
    plan: { before_write: HookEntry[]; after_write: HookEntry[] };
    work: { before_task: HookEntry[]; after_task: HookEntry[] };
  }
  ```

  with:

  ```ts
  export interface HookEntry { uses: string; continue_on_error: boolean; check?: string }
  export interface PhaseHooks {
    before_plan: HookEntry[];
    after_plan: HookEntry[];
    before_work: HookEntry[];
    after_work: HookEntry[];
  }
  ```

- [ ] **Step 4: Implement the parser change.** In
  `plugins/newton/scripts/lib/plan.ts`, replace the whole block from
  `export function emptyHooks()` through the end of `parseHooks`
  (i.e. `emptyHooks`, `parseHookEntries`, `parseHooks`) with:

  ```ts
  export function emptyHooks(): PhaseHooks {
    return { before_plan: [], after_plan: [], before_work: [], after_work: [] };
  }

  const HOOK_POINTS = ['before_plan', 'after_plan', 'before_work', 'after_work'] as const;
  type HookPoint = (typeof HOOK_POINTS)[number];
  const HOOK_POINT_MIGRATION: Record<string, string> = {
    before_write: 'hooks: "before_write" is now "before_plan"',
    after_write: 'hooks: "after_write" is now "after_plan"',
    before_task: 'hooks: "before_task" was deleted, not renamed — per-task hooks no longer exist',
    after_task: 'hooks: "after_task" was deleted, not renamed — per-task hooks no longer exist',
  };

  function parseHookEntries(v: YamlValue | undefined, where: string, issues: Issues): HookEntry[] {
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      issues.add(`${where} must be an array`);
      return [];
    }
    const out: HookEntry[] = [];
    for (const entry of v) {
      if (!isMap(entry)) {
        issues.add(`${where} entries must be maps with a "uses" key`);
        continue;
      }
      for (const k of Object.keys(entry)) {
        if (k !== 'uses' && k !== 'continue_on_error' && k !== 'check') issues.add(`${where}: unknown hook key "${k}"`);
      }
      if (typeof entry.uses !== 'string' || !HOOK_USES.test(entry.uses)) {
        issues.add(`${where}: "uses" must match skill:<name> or script:<path>`);
        continue;
      }
      if (entry.continue_on_error !== undefined && typeof entry.continue_on_error !== 'boolean') {
        issues.add(`${where}: "continue_on_error" must be a boolean`);
        continue;
      }
      if (entry.check !== undefined && typeof entry.check !== 'string') {
        issues.add(`${where}: "check" must be a string`);
        continue;
      }
      const parsed: HookEntry = { uses: entry.uses, continue_on_error: entry.continue_on_error === true };
      if (typeof entry.check === 'string') parsed.check = entry.check;
      out.push(parsed);
    }
    return out;
  }

  function parseHooks(v: YamlValue | undefined, issues: Issues): PhaseHooks {
    const hooks = emptyHooks();
    if (v === undefined) return hooks;
    if (!isMap(v)) {
      issues.add('"hooks" must be a map');
      return hooks;
    }
    for (const point of Object.keys(v)) {
      if (point in HOOK_POINT_MIGRATION) {
        issues.add(HOOK_POINT_MIGRATION[point]);
        continue;
      }
      if (!(HOOK_POINTS as readonly string[]).includes(point)) {
        issues.add(`hooks: unknown hook point "${point}"`);
        continue;
      }
      hooks[point as HookPoint] = parseHookEntries(v[point], `hooks.${point}`, issues);
    }
    return hooks;
  }
  ```

  No other function in `plan.ts` changes — `OVERVIEW_KEYS` already
  lists `'hooks'` as the single top-level key and stays as-is;
  `checkUnknownKeys` still runs against it unchanged, since the
  vocabulary change is entirely inside `parseHooks`/`parseHookEntries`,
  one level below the frontmatter-key check.

- [ ] **Step 5: Run and confirm GREEN.**

  ```
  node --test plugins/newton/tests/plan-model.test.ts
  ```

  Expected: all 16 tests pass.

  ```
  ℹ tests 16
  ℹ suites 0
  ℹ pass 16
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```

- [ ] **Step 6: Commit.**

  ```
  git add plugins/newton/scripts/lib/types.ts plugins/newton/scripts/lib/plan.ts plugins/newton/tests/plan-model.test.ts
  git commit -m "feat: flatten hook vocabulary to four phase points

  Replace nested plan/work HookEntry lists with the flat
  before_plan/after_plan/before_work/after_work vocabulary and add
  the optional check field for guard-rail regeneration. Old
  before_write/after_write/before_task/after_task keys now fail
  loudly with a migration-hint error instead of a generic
  unknown-key message.

  Co-authored-by: Claude Sonnet 5 <noreply@anthropic.com>"
  ```
