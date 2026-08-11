---
name: plan
description: Use when an approved Newton overview exists and task files must be written — fans out one writer subagent per task (always), auto-verifies with deterministic lint plus per-task verifier agents, runs before_plan/after_plan hooks and guard-rail generation, and flips the plan to ready. Never writes implementation code.
model: sonnet
effort: xhigh
allowed-tools: Read
metadata:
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
2. `.newton/config.json` (if present) parses:
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts` on any valid plan
   dir surfaces `ConfigError`s — a malformed config stops the run.

## Pipeline

1. **Skeletons.** From the overview's dependency table derive one
   skeleton per task: `task`, `slug`, `requires`, goal (one sentence),
   `files` it may create/modify, plus any `model`/`effort`/`agent`/
   `skills` hints. The skeletons are the DAG — check for cycles and
   same-wave file overlaps by eye now; lint re-checks after writing.
2. **Guard-rail generation.** Call
   `findMissingGuardrails(projectRoot, planSlug, hooks)` (task 4,
   `lib/guardrails.ts`) against the overview's hook entries; for
   each `MissingGuardrail` it returns, write a script satisfying
   its `check` sentence to its `scriptPath`. A guard-rail entry
   with no `check:` line fails lint at step 6 instead of being
   papered over here.
3. **Knowledge recall.** Run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/recall.ts <PLAN_DIR> before_plan <ROOT>`,
   capturing its output. It prints nothing when
   `.newton/config.json`'s `knowledge.auto_recall` is `"off"`;
   otherwise it prints a block of relevant chunks for writers to use
   as extra context. A non-zero exit is reported alongside other
   findings; it does not abort the phase.
4. **`before_plan` hooks.** Run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/run-hooks.ts <PLAN_DIR> before_plan --root <ROOT>`.
   Exit `1` aborts the phase now — report the stderr line naming the
   failing hook, its tier, and its exit code, then stop. Otherwise
   parse the JSON on stdout and walk its `results` array in order:
   for each entry with `kind: "skill"`, invoke it via the Skill tool
   using its `target` as the skill name, in that array position,
   before moving on; `kind: "script"` entries need no further action
   beyond folding their `stdout` into context. Collect the recall
   output and every entry's output — they are injected into every
   writer prompt verbatim.
5. **Fan-out.** One writer subagent per task, always — no threshold.
   Each writer receives exactly: the full overview body, its own
   skeleton, the recall output, the hook outputs, and the size
   budget. Build the prompt from `references/writer-prompt.md`.
   Dispatch writers of every task in parallel; they write independent
   files (skeleton `files` lists must not overlap within a wave —
   enforced later by lint, but do not knowingly dispatch a
   collision).
6. **Deterministic lint.**
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts <PLAN_DIR> --root <ROOT>`
   Exit 1 → collect findings per task for the rewrite loop, including
   any guard-rail hook entry missing its `check:` line. Never
   hand-fix a writer's file yourself; rewrites go through writers.
7. **Verifier fan-out.** One verifier subagent per task file. Each
   receives the overview body, one task file, and
   `references/verifier-checklist.md`, and returns findings or a
   clean pass. Verifiers judge semantics lint cannot: invented APIs,
   non-runnable commands, contradictions with the overview.
8. **Targeted rewrite loop.** For each task with lint or verifier
   findings: dispatch a fresh writer with the original inputs plus
   the findings. Re-lint and re-verify only rewritten tasks. Maximum
   `plan.rewrite_attempts` from `.newton/config.json` (default 2) per
   task — then stop and present the surviving findings to the user
   instead of thrashing.
9. **`after_plan` hooks**, same execution contract as step 4
   (`node ${CLAUDE_PLUGIN_ROOT}/scripts/run-hooks.ts <PLAN_DIR> after_plan --root <ROOT>`),
   except a non-zero exit is reported in the phase summary rather
   than aborting — `after_*` points never gate.
10. **Flip and report.**
    `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <PLAN_DIR> overview ready`
    Report the task table (number, slug, requires, wave) and any
    warnings lint left standing. Hand off to `newton:work`.

## Hard Gates

- Writers and verifiers receive small contexts by design; never paste
  extra repo files into their prompts "for safety".
- You never write or edit task-file content — not even "small fixes".
- A plan with unresolved lint errors is never flipped to `ready`.
