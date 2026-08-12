---
task: 1
slug: schema
requires: []
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/lib/types.ts
  - plugins/newton/scripts/lib/plan.ts
  - plugins/newton/tests/plan-model.test.ts
---

# Task One — `prerequisites` field on overview frontmatter

Read `000-overview.md` first (Decision 5). This task **modifies**
three existing, already-shipped files from `newton-planning-core`
(tasks 1/2, plugin version `0.2.0`). Read them fresh before editing —
do not assume their content from this task file if time has passed
since 2026-07-20.

`prerequisites: string[]` is validated for *shape only* here (array of
non-empty strings, defaults to `[]`) — whether each named folder
actually exists and is `done` is checked later, at lint time, by
`prerequisites.ts` (task 2), which needs filesystem access this pure
parser deliberately does not have.

**Interfaces (added):**

```ts
// types.ts — OverviewFrontmatter gains:
export interface OverviewFrontmatter {
  plan: string; created: string; status: PlanStatus; tasks: number; hooks: PhaseHooks;
  prerequisites: string[];
}
```

- [ ] **Step 1: Extend `plugins/newton/tests/plan-model.test.ts`**

Insert these three tests immediately after the existing
`'parseOverviewFrontmatter rejects bad hooks shapes'` test (before the
`writePlanDir` helper):

```ts
test('parseOverviewFrontmatter defaults prerequisites to an empty array', () => {
  const ov = parseOverviewFrontmatter({ plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1 }, 'o.md');
  assert.deepEqual(ov.prerequisites, []);
});

test('parseOverviewFrontmatter accepts a list of prerequisite plan directories', () => {
  const ov = parseOverviewFrontmatter({
    plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1,
    prerequisites: ['2026-07-19-newton-planning-core', '2026-07-20-newton-knowledge-server'],
  }, 'o.md');
  assert.deepEqual(ov.prerequisites, ['2026-07-19-newton-planning-core', '2026-07-20-newton-knowledge-server']);
});

test('parseOverviewFrontmatter rejects a non-array or empty-string prerequisites entry', () => {
  assert.throws(
    () => parseOverviewFrontmatter(
      { plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1, prerequisites: 'nope' }, 'o.md',
    ),
    PlanValidationError,
  );
  assert.throws(
    () => parseOverviewFrontmatter(
      { plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1, prerequisites: [''] }, 'o.md',
    ),
    PlanValidationError,
  );
});
```

The file's existing imports already cover everything these tests need
(`parseOverviewFrontmatter`, `PlanValidationError`, `assert`) — no new
import lines required.

- [ ] **Step 2: Run tests to verify the new ones fail**

Run: `node --test plugins/newton/tests/plan-model.test.ts`
Expected: the 3 new tests FAIL (unknown key `"prerequisites"` /
`ov.prerequisites` is `undefined`); all pre-existing tests in the file
still PASS.

- [ ] **Step 3: Add `prerequisites` to `plugins/newton/scripts/lib/types.ts`**

Change only the `OverviewFrontmatter` interface; every other line in
the file is untouched:

```ts
export interface OverviewFrontmatter {
  plan: string; created: string; status: PlanStatus; tasks: number; hooks: PhaseHooks;
  prerequisites: string[];
}
```

- [ ] **Step 4: Update `plugins/newton/scripts/lib/plan.ts`**

Two changes to the existing file:

1. Add `'prerequisites'` to `OVERVIEW_KEYS`:

```ts
const OVERVIEW_KEYS = ['plan', 'created', 'status', 'tasks', 'hooks', 'prerequisites'];
```

2. Replace the `parseOverviewFrontmatter` function with:

```ts
export function parseOverviewFrontmatter(data: YamlMap, file: string): OverviewFrontmatter {
  const issues = new Issues(file);
  checkUnknownKeys(data, OVERVIEW_KEYS, issues);
  if (typeof data.plan !== 'string' || !KEBAB.test(data.plan)) issues.add('"plan" must be kebab-case');
  if (typeof data.created !== 'string' || !ISO_DATE.test(data.created)) issues.add('"created" must be YYYY-MM-DD');
  if (typeof data.status !== 'string' || !(PLAN_STATUSES as readonly string[]).includes(data.status)) {
    issues.add(`"status" must be one of: ${PLAN_STATUSES.join(', ')}`);
  }
  if (!isPositiveInt(data.tasks)) issues.add('"tasks" must be a positive integer');
  const hooks = parseHooks(data.hooks, issues);
  const prerequisites: string[] = [];
  if (data.prerequisites !== undefined) {
    if (!Array.isArray(data.prerequisites)) {
      issues.add('"prerequisites" must be an array of plan-directory names');
    } else {
      for (const p of data.prerequisites) {
        if (typeof p === 'string' && p.length > 0) prerequisites.push(p);
        else issues.add(`"prerequisites" entries must be non-empty strings, got ${JSON.stringify(p)}`);
      }
    }
  }
  issues.throwIfAny();
  return {
    plan: data.plan as string,
    created: data.created as string,
    status: data.status as PlanStatus,
    tasks: data.tasks as number,
    hooks,
    prerequisites,
  };
}
```

Every other function in `plan.ts` (`emptyHooks`, `parseHookEntries`,
`parseHooks`, `parseTaskFrontmatter`, `loadPlanDir`, `PlanValidationError`,
`Issues`) is unchanged.

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/plan-model.test.ts`
Expected: PASS — all tests, 0 failures. Then the full suite to confirm
nothing regressed: `node --test plugins/newton/tests/*.test.ts` →
PASS (existing overview fixtures with no `prerequisites:` key
continue to parse fine — the field defaults to `[]`).

- [ ] **Step 6: Commit**

```bash
git add plugins/newton/scripts/lib/types.ts plugins/newton/scripts/lib/plan.ts plugins/newton/tests/plan-model.test.ts
git commit -m "$(cat <<'EOF'
feat: add prerequisites field to plan overview frontmatter

Structural validation only (non-empty strings, defaults to []) —
existence and done-status of named prerequisite plans is checked
separately at lint time, which needs filesystem access this parser
doesn't have.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
