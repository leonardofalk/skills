---
task: 10
slug: work-skill
requires: [3, 5, 6]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/skills/work/SKILL.md
  - plugins/newton/skills/work/references/executor-prompt.md
  - plugins/newton/skills/work/references/report-template.md
---

# Task Ten — newton:work skill

Read `000-overview.md` first. Requires Tasks 3, 5, 6 (waves, lint,
status CLIs, referenced by exact command).

Prose only. Copy the file contents below exactly.

- [ ] **Step 1: Create `plugins/newton/skills/work/SKILL.md`**

```markdown
---
name: work
description: Use when a Newton plan is ready and its tasks must be delivered — computes dispatch waves from the DAG, runs executor subagents in parallel with before_task/after_task hooks, isolates failures (block dependents, keep independent branches running), commits per task, and reports once at the end. The orchestrator never writes implementation code.
model: sonnet
effort: medium
author: Leonardo <leonardo.falk@hotmail.com>
created_at: 2026-07-19
updated_at: 2026-07-19
---

# Newton Work

Deliver a ready plan. You orchestrate; executors implement. You never
write implementation code, and executors never run git — commits are
yours, serialized, one per completed task.

Set `PLAN_DIR` and `ROOT` in every command below.

## Entry Gate (refuse loudly if any fails)

1. `node ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts <PLAN_DIR> --root <ROOT>`
   exits 0 — re-lint always; the plan may have been hand-edited since
   `newton:plan` ran.
2. Overview `status: ready` (a `done`/`in_progress` plan needs no
   entry; `approved` means `newton:plan` has not run).
3. Working tree is clean (`git status --porcelain` is empty) — task
   commits must contain only task work.

Then: `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <PLAN_DIR> overview in_progress`

## Delivery Loop

Repeat until `next` is empty:

1. `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-waves.ts <PLAN_DIR> --next`
   → the dispatchable task numbers (pending, all requires done).
2. For each task in `next`, in parallel:
   - `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <PLAN_DIR> task <N> in_progress`
   - Run `work.before_task` hooks from the overview frontmatter
     (`skill:` → Skill tool, `script:` → run it; non-zero +
     `continue_on_error: false` marks the task failed without
     dispatching). Capture output.
   - Dispatch one executor subagent built from
     `references/executor-prompt.md`. Honor the task frontmatter:
     `model`/`effort` → the Agent call's model/effort; `agent` → the
     named agent type; `skills` → instruct the executor to load them
     first. Executor input is exactly: overview body + its task file +
     before_task hook output.
3. When an executor finishes:
   - Executor reported failure → `plan-status.ts <PLAN_DIR> task <N> failed`
     (dependents auto-cascade to `blocked`), record the reason for
     the report, and keep every unrelated branch running.
   - Executor reported success → run `work.after_task` hooks. A
     failing blocking hook = task failure (a task is not done until
     its gate passes): mark `failed` as above. All pass →
     `plan-status.ts <PLAN_DIR> task <N> done`, then commit (below).
4. Loop back to `--next` for newly unblocked tasks.

## Commit Per Task (orchestrator-only, serialized)

If `work.commit_per_task` in `newton.yml` is true (default): after a
task flips to `done`, stage that task's `files:` list plus its plan
task file (status change) and commit. Message format follows the
project's/user's own commit conventions from your context — Newton
mandates the mechanic, never the format. Never use `git add -A`;
never batch two tasks into one commit.

## Wrap-up

- All tasks `done` →
  `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <PLAN_DIR> overview done`
- Any `failed`/`blocked` remain → leave the overview `in_progress`;
  the user fixes and re-runs `newton:work` (entry gate tolerates
  `in_progress`), which resumes: `done` tasks are skipped, `failed`/
  `blocked` are reset via `plan-status.ts task <N> pending` only when
  the user says the cause is fixed.
- Either way, produce the consolidated report from
  `references/report-template.md` — one report at the end, not a
  drip-feed during the run.
```

- [ ] **Step 2: Create `plugins/newton/skills/work/references/executor-prompt.md`**

```markdown
# Executor Subagent Prompt Template

Fill every `{{...}}` slot; send the result as the subagent's task.

---

You are executing ONE task of an approved Newton plan. Follow the
task file exactly — it contains complete code and exact commands.

Rules:

- {{if skills}}First load these skills via the Skill tool:
  {{skills}}.{{end}}
- Follow the steps in order; run every verification command and
  compare against the stated expected output.
- Touch only the files the task's `files:` list names. If the task
  turns out to require touching anything else, STOP and report the
  gap instead of improvising.
- Never run git commands — the orchestrator owns commits (skip any
  commit steps inside the task body; report what they would have
  staged instead).
- If a step's expected output does not match reality, stop and report
  the mismatch verbatim: expected vs actual. Do not force through
  blockers.
- Finish by reporting: DONE plus verification evidence (test output),
  or FAILED plus the exact failing step, command and output.

## Plan overview

{{full 000-overview.md body}}

## Your task file

{{full task file content}}

## before_task hook output

{{hook outputs, or "none"}}
```

- [ ] **Step 3: Create `plugins/newton/skills/work/references/report-template.md`**

```markdown
# Consolidated Delivery Report Template

One report at the end of a `newton:work` run:

    ## Delivery report: <plan> (<plan-dir>)

    | Task | Slug | Status | Wave | Notes |
    | ---- | ---- | ------ | ---- | ----- |
    | 1    | ...  | done   | 1    | commit <short-sha> |
    | 2    | ...  | failed | 2    | <one-line reason> |
    | 3    | ...  | blocked| 3    | blocked by 2 |

    **Failures**
    - Task 2 (<slug>): what failed (exact step/command), the error
      output that matters, and the suspected cause.

    **Blocked chains**
    - 2 → 3 → 5: unblock by fixing task 2, then
      `plan-status.ts <PLAN_DIR> task 2 pending` and re-run newton:work.

    **Suggested next actions**
    - The single most useful thing the user should do first.

Keep notes to one line each; the Failures section carries the detail.
Report facts (exit codes, test counts), not reassurance.
```

- [ ] **Step 4: Validate**

Run: `claude plugin validate --strict plugins/newton`
Expected: `✔ Validation passed`

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/skills/work/
git commit -m "$(cat <<'EOF'
feat: add newton:work skill with executor and report references

Wave-based parallel delivery: hook gates, failure isolation with
blocked-cascade, serialized per-task commits, consolidated report.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
