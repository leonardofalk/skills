---
name: plan
description: Use when an approved Newton overview exists and task files must be written — fans out one writer subagent per task (always), auto-verifies with deterministic lint plus per-task verifier agents, runs before_write/after_write hooks, and flips the plan to ready. Never writes implementation code.
model: sonnet
effort: high
author: Leonardo <leonardo.falk@hotmail.com>
created_at: 2026-07-19
updated_at: 2026-07-19
---

# Newton Plan

Turn an approved overview into verified task files via always-fan-out
writing. The lead (you) never writes a task file's content yourself —
writers do; you write skeletons, dispatch, verify, and gate.

Set `PLAN_DIR` to the spec folder and `ROOT` to the project root in
every command below.

## Entry Gate (refuse loudly if any fails)

1. `<PLAN_DIR>/000-overview.md` exists with `status: approved`
   (`ready` means this skill already ran; `draft` means the user has
   not approved — send them back to `newton:brainstorm`).
2. `newton.yml` (if present) parses:
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts` on any valid plan
   dir surfaces `ConfigError`s — a malformed config stops the run.

## Pipeline

1. **Skeletons.** From the overview's dependency table derive one
   skeleton per task: `task`, `slug`, `requires`, goal (one sentence),
   `files` it may create/modify, plus any `model`/`effort`/`agent`/
   `skills` hints. The skeletons are the DAG — check for cycles and
   same-wave file overlaps by eye now; lint re-checks after writing.
2. **`before_write` hooks** from the overview frontmatter, in order:
   - `skill:<name>` → invoke that skill via the Skill tool;
   - `script:<path>` → run `node <path>` (or the file's own
     interpreter) from the project root, capturing stdout.
   Non-zero exit with `continue_on_error: false` (the default) stops
   the phase: report which hook failed and its output, then stop.
   Collect all hook outputs — they are injected into every writer
   prompt verbatim.
3. **Fan-out.** One writer subagent per task, always — no threshold.
   Each writer receives exactly: the full overview body, its own
   skeleton, the hook outputs, and the size budget. Build the prompt
   from `references/writer-prompt.md`. Dispatch writers of every task
   in parallel; they write independent files (skeleton `files` lists
   must not overlap within a wave — enforced later by lint, but do
   not knowingly dispatch a collision).
4. **Deterministic lint.**
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts <PLAN_DIR> --root <ROOT>`
   Exit 1 → collect findings per task for the rewrite loop. Never
   hand-fix a writer's file yourself; rewrites go through writers.
5. **Verifier fan-out.** One verifier subagent per task file. Each
   receives the overview body, one task file, and
   `references/verifier-checklist.md`, and returns findings or a
   clean pass. Verifiers judge semantics lint cannot: invented APIs,
   non-runnable commands, contradictions with the overview.
6. **Targeted rewrite loop.** For each task with lint or verifier
   findings: dispatch a fresh writer with the original inputs plus
   the findings. Re-lint and re-verify only rewritten tasks. Maximum
   `plan.rewrite_attempts` from `newton.yml` (default 2) per task —
   then stop and present the surviving findings to the user instead
   of thrashing.
7. **`after_write` hooks**, same execution rules as step 2.
8. **Flip and report.**
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <PLAN_DIR> overview ready`
   Report the task table (number, slug, requires, wave) and any
   warnings lint left standing. Hand off to `newton:work`.

## Hard Gates

- Writers and verifiers receive small contexts by design; never paste
  extra repo files into their prompts "for safety".
- You never write or edit task-file content — not even "small fixes".
- A plan with unresolved lint errors is never flipped to `ready`.
