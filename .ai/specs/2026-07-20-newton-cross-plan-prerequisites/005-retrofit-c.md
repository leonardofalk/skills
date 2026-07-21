---
task: 5
slug: retrofit-c
requires: [1, 2, 3, 4]
status: pending
model: sonnet
effort: medium
files:
  - .ai/specs/2026-07-19-newton-planning-core/000-overview.md
  - .ai/specs/2026-07-19-newton-planning-core/001-yaml-frontmatter.md
  - .ai/specs/2026-07-19-newton-planning-core/002-plan-model.md
  - .ai/specs/2026-07-19-newton-planning-core/003-dag-waves.md
  - .ai/specs/2026-07-19-newton-planning-core/004-config.md
  - .ai/specs/2026-07-19-newton-planning-core/005-lint.md
  - .ai/specs/2026-07-19-newton-planning-core/006-status.md
  - .ai/specs/2026-07-19-newton-planning-core/007-context-monitor.md
  - .ai/specs/2026-07-19-newton-planning-core/008-brainstorm-skill.md
  - .ai/specs/2026-07-19-newton-planning-core/009-plan-skill.md
  - .ai/specs/2026-07-19-newton-planning-core/010-work-skill.md
  - .ai/specs/2026-07-19-newton-planning-core/011-manifests-cleanup.md
  - .ai/specs/2026-07-19-newton-planning-core/012-e2e-verification.md
  - .ai/specs/2026-07-20-newton-knowledge-server/000-overview.md
---

# Task Five — backfill A's status and prove the gate on the real A/C pair

Read `000-overview.md` first (Decision 8, "Real-world proof" in
Testing Strategy). Requires Tasks 1–4 (the whole feature must exist).
This is the only task in this plan that is not a fixture-based test —
it runs the real, finished feature against the real `A` and `C` plan
directories already in this repository.

**Why the backfill is needed, not optional:** confirmed by reading
`.ai/specs/2026-07-19-newton-planning-core/000-overview.md` directly —
its frontmatter still says `status: approved`, even though all 12
tasks are implemented, tested, and committed (`plugin.json` is
`0.2.0`; the last commit before this plan started was `test: add
black-box e2e lifecycle test for newton CLIs`). A was built with
`superpowers:subagent-driven-development`, not `newton:work`, because
Newton's own tooling didn't exist yet to build itself — so its status
frontmatter was never advanced through the state machine it now
enforces on everyone else. Without this backfill, this feature's own
first real check would incorrectly report A as not done.

- [ ] **Step 1: Backfill every task in A to `done`**

Run, from the repo root:

```bash
PLAN_DIR=.ai/specs/2026-07-19-newton-planning-core
for n in 1 2 3 4 5 6 7 8 9 10 11 12; do
  node plugins/newton/scripts/plan-status.ts "$PLAN_DIR" task "$n" in_progress
  node plugins/newton/scripts/plan-status.ts "$PLAN_DIR" task "$n" done
done
```

Each task's frontmatter goes `pending → in_progress → done`, matching
the same sequence `newton:work` would have driven it through, in the
same order the git history shows they were actually built (task
numbers 1–12 match the commit order exactly).

- [ ] **Step 2: Backfill A's overview to `done`**

```bash
node plugins/newton/scripts/plan-status.ts "$PLAN_DIR" overview ready
node plugins/newton/scripts/plan-status.ts "$PLAN_DIR" overview in_progress
node plugins/newton/scripts/plan-status.ts "$PLAN_DIR" overview done
```

`transitionOverview` enforces `approved → ready → in_progress → done`
in order — there is no shortcut, by design.

- [ ] **Step 3: Verify the backfill didn't break A's own lint**

```bash
node plugins/newton/scripts/lint-plan.ts "$PLAN_DIR"
```

Expected: `plan lint: OK`. Also spot-check the frontmatter actually
changed: `grep -c "status: done" .ai/specs/2026-07-19-newton-planning-core/*.md`
should report `1` for the overview and each of the 12 task files (13
total matches across 13 files).

- [ ] **Step 4: Add the real `prerequisites:` field to C's overview**

Edit `.ai/specs/2026-07-20-newton-knowledge-server/000-overview.md`'s
frontmatter from:

```yaml
---
plan: newton-knowledge-server
created: 2026-07-20
status: approved
tasks: 12
---
```

to:

```yaml
---
plan: newton-knowledge-server
created: 2026-07-20
status: approved
tasks: 12
prerequisites:
  - 2026-07-19-newton-planning-core
---
```

- [ ] **Step 5: Update C's prose Prerequisites section**

In the same file's `## Prerequisites` section, the second paragraph
currently ends:

```markdown
...are exactly as assumed
throughout tasks 1, 5, and 9. A's own task 11 (manifests-cleanup) had
also already run, which is why this plan's task 11 edits `plugin.json`
and `marketplace.json` in place against their real current content
instead of a hypothetical starting point.
```

Append a new paragraph immediately after it (still inside `##
Prerequisites`, before the next `## Decisions` heading):

```markdown

**Machine-enforced as of 2026-07-20:** this dependency is now also a
real `prerequisites:` frontmatter entry (see this file's frontmatter
above), checked by `lint-plan.ts` — the plan
`newton-cross-plan-prerequisites` implements the gate this paragraph
used to only describe in prose.
```

- [ ] **Step 6: Prove the gate passes end-to-end on the real pair**

```bash
node plugins/newton/scripts/lint-plan.ts .ai/specs/2026-07-20-newton-knowledge-server --root .
```

Expected: `plan lint: OK` — including the new prerequisite check,
which is now exercising the real `checkPrerequisites` path against
the real, now-`done` sub-project A. This is the actual case that
motivated the whole plan, made to pass for real rather than against a
fixture.

- [ ] **Step 7: Commit**

```bash
git add .ai/specs/2026-07-19-newton-planning-core/ .ai/specs/2026-07-20-newton-knowledge-server/000-overview.md
git commit -m "$(cat <<'EOF'
chore: backfill A's status to done, declare it as C's real prerequisite

A was built with subagent-driven-development before newton:work
existed, so its status frontmatter never advanced past "approved"
despite being fully implemented and shipped at 0.2.0. Backfills all
12 task statuses and the overview through the real state machine,
then makes C's dependency on A a real, lint-checked prerequisites:
entry instead of prose — confirmed passing end to end.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
