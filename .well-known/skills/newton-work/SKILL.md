---
name: work
description: Use when a Newton plan is ready and its tasks must be delivered — computes dispatch waves from the DAG, runs executor subagents in parallel bracketed by once-per-run before_work/after_work hooks and guard-rail regeneration, isolates failures (block dependents, keep independent branches running), commits per task, and reports once at the end. The orchestrator never writes implementation code.
model: sonnet
effort: medium
allowed-tools: Read
metadata:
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
4. **Guard-rail regeneration.** Call
   `findMissingGuardrails(projectRoot, planSlug, hooks)` (task 4,
   `lib/guardrails.ts`) against the overview's hook entries; for
   each `MissingGuardrail` it returns, write a script satisfying
   its `check` sentence to its `scriptPath` before proceeding.

Then, in order:

- Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/recall.ts <PLAN_DIR> before_work <ROOT>`,
  capturing its output as run context. It prints nothing when
  `.newton/config.json`'s `knowledge.auto_recall` is `"off"`.
- Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/run-hooks.ts <PLAN_DIR> before_work --root <ROOT>`.
  Exit `1` aborts before any task is dispatched — report the stderr
  line naming the failing hook, its tier, and its exit code.
  Otherwise parse the JSON on stdout and walk `results` in order:
  for each `kind: "skill"` entry, invoke it via the Skill tool using
  `target`, in that position; `kind: "script"` entries need no
  further action.
- `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <PLAN_DIR> overview in_progress`

## Delivery Loop

`before_work`/`after_work` are phase-level, not per-task — they ran
once at entry (above) and run once more at wrap-up (below). No hook
runs between individual tasks — per-task hooks were removed from
this vocabulary.

Repeat until `next` is empty:

1. `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-waves.ts <PLAN_DIR> --next`
   → the dispatchable task numbers (pending, all requires done).
2. For each task in `next`, in parallel:
   - `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <PLAN_DIR> task <N> in_progress`
   - Dispatch one executor subagent built from
     `references/executor-prompt.md`. Honor the task frontmatter:
     `model`/`effort` → the Agent call's model/effort; `agent` → the
     named agent type; `skills` → instruct the executor to load them
     first. Executor input is exactly: overview body + its task file.
3. When an executor finishes:
   - Executor reported failure → `plan-status.ts <PLAN_DIR> task <N> failed`
     (dependents auto-cascade to `blocked`), record the reason for
     the report, and keep every unrelated branch running.
   - Executor reported success → `plan-status.ts <PLAN_DIR> task <N> done`,
     then commit (below).
4. Loop back to `--next` for newly unblocked tasks.

## Commit Per Task (orchestrator-only, serialized)

If `work.commit_per_task` in `.newton/config.json` is true (default): after a
task flips to `done`, stage that task's `files:` list plus its plan
task file (status change) and commit. Message format follows the
project's/user's own commit conventions from your context — Newton
mandates the mechanic, never the format. Never use `git add -A`;
never batch two tasks into one commit.

## Wrap-up

- All tasks `done` → run
  `node ${CLAUDE_PLUGIN_ROOT}/scripts/run-hooks.ts <PLAN_DIR> after_work --root <ROOT>`,
  capturing its output for the report (a failure here is reported,
  never rolled back — `after_*` points never gate), then
  `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <PLAN_DIR> overview done`
  — this also deletes `.newton/tmp/scripts/<plan-slug>/`, the plan's
  guard rails, since the work they gated is finished.
- Any `failed`/`blocked` remain → leave the overview `in_progress`;
  the user fixes and re-runs `newton:work` (entry gate tolerates
  `in_progress`), which resumes: `done` tasks are skipped, `failed`/
  `blocked` are reset via `plan-status.ts task <N> pending` only when
  the user says the cause is fixed.
- Either way, produce the consolidated report from
  `references/report-template.md` — one report at the end, not a
  drip-feed during the run.
