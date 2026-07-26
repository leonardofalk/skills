---
task: 9
slug: skills-update
requires: [4, 5, 6, 8]
status: done
files:
  - plugins/newton/skills/brainstorm/SKILL.md
  - plugins/newton/skills/brainstorm/references/interview-guide.md
  - plugins/newton/skills/plan/SKILL.md
  - plugins/newton/skills/plan/references/writer-prompt.md
  - plugins/newton/skills/plan/references/verifier-checklist.md
  - plugins/newton/skills/work/SKILL.md
  - plugins/newton/skills/work/references/executor-prompt.md
  - plugins/newton/skills/work/references/report-template.md
---

# Task Nine — Skills Update

Read `000-overview.md` first.

## Interfaces

This task reconciles user-facing skill prose with the new layout and
vocabulary landed by tasks 1–8. No code is touched. Two rename tables
are the authoritative reference for "correct" across all 8 files
below; every checkbox step must leave the file consistent with both.

**Hook-vocabulary rename table** (source: overview Decision 4;
migration-hint strings confirmed verbatim in
`002-hook-schema.md`'s Interfaces section):

| Old name                          | New name      | What changed                                                                                                                |
| ---------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------|
| `before_write` (`plan.before_write`) | `before_plan` | Renamed only. Gates: a script's non-zero exit aborts the phase.                                                             |
| `after_write` (`plan.after_write`)   | `after_plan`  | Renamed only. Never gates: failure is reported, phase result stands.                                                        |
| `before_task` (`work.before_task`)   | *(deleted)*   | Not renamed. `before_work` is its nearest relative but is phase-level — it runs once at `newton:work`'s entry, never per task. |
| `after_task` (`work.after_task`)     | *(deleted)*   | Not renamed. `after_work` is its nearest relative but is phase-level — it runs once at `newton:work`'s wrap-up, never per task. |

**Path rename table** (source: overview Decisions 1 and 3; confirmed
by `001-paths-layout.md`'s `paths.ts` and `005-specs-root.md`):

| Old path                | New path              |
| ------------------------ | ---------------------- |
| `.ai/specs`              | `.newton/specs`        |
| `.ai/specs/*/`           | `.newton/specs/*/`     |
| `newton.yml`             | `.newton/config.json`  |

**New CLI contracts referenced below** (source: `006-hook-runner.md`
and `008-session-knowledge.md`, both already merged):

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/run-hooks.ts <plan-dir> <point> [--root <project-root>]
```

Exit `0` and prints `{ point, aborted, abortedAt?, results: [...] }`
as JSON to stdout. Exit `1` means the phase must abort now (a
`before_*` point had a failing `script:` entry); stderr carries a
one-line `run-hooks: <point> aborted — <tier> hook "<uses>" exited
<code>` message. `<point>` is one of `before_plan`/`after_plan`/
`before_work`/`after_work`. Each `results[]` entry with `kind:
"skill"` is returned **unexecuted** — the calling skill must invoke it
itself via the Skill tool, using `target` as the skill name, in that
array position, before moving on to the next entry; `kind: "script"`
entries are already executed, nothing further to do beyond folding
`stdout` into context for `before_*` points.

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/recall.ts <plan-dir> <before_plan|before_work> [project-root]
```

Exit `0` in the normal case, printing a `newton: relevant knowledge
context (<point>) —` block (or nothing if there was nothing to say —
including when `.newton/config.json`'s `knowledge.auto_recall` is
`"off"`, which `recall.ts` checks internally, or when the plan
overview can't be read, which is reported inline and still exits
`0`). Exit `1` only on a usage error or a propagated config/store/
search failure; this is reported, not gating — recall is
supplementary context, not a guard rail.

## Steps

- [ ] **Step 1: `plugins/newton/skills/brainstorm/SKILL.md`**

  Five separate regions change.

  Region A — Process step 1 ("Ground yourself"). Old:

  ```
  1. **Ground yourself.** Read `newton.yml` at the project root if it
     exists (size budgets live there). Scan `.ai/specs/` for related
     prior plans and read the closest ones. Explore the repo enough to
     ask informed questions.
  ```

  New:

  ```
  1. **Ground yourself.** Read `.newton/config.json` at the project
     root if it exists (size budgets and hooks live there). Scan
     `.newton/specs/` for related prior plans and read the closest
     ones. Explore the repo enough to ask informed questions.
  ```

  Region B — Process step 4's hook bullet. Old:

  ```
  4. **Capture Newton-specific decisions.** During the interview,
     explicitly ask about and record:
     - lifecycle hooks for this plan (`plan.before_write`,
       `plan.after_write`, `work.before_task`, `work.after_task`) —
       each as `skill:<name>` or `script:<path>`;
  ```

  New:

  ```
  4. **Capture Newton-specific decisions.** During the interview,
     explicitly ask about and record:
     - lifecycle hooks for this plan (`before_plan`, `after_plan`,
       `before_work`, `after_work`) — each as `skill:<name>` or
       `script:<path>`;
  ```

  Region C — the prerequisite bullet later in the same step. Old
  sentence fragment:

  ```
     folder being fully `done` before `newton:work` can deliver it? List
     `.ai/specs/*/` directories as a picker rather than asking the
  ```

  New:

  ```
     folder being fully `done` before `newton:work` can deliver it? List
     `.newton/specs/*/` directories as a picker rather than asking the
  ```

  Region D — Process step 6's write path. Old:

  ```
  6. **Write the overview** to
     `.ai/specs/YYYY-MM-DD-<plan-slug>/000-overview.md` (creation date,
     kebab-case slug).
  ```

  New:

  ```
  6. **Write the overview** to
     `.newton/specs/YYYY-MM-DD-<plan-slug>/000-overview.md` (creation
     date, kebab-case slug).
  ```

  Region E — Output Contract's size-budget sentence. Old:

  ```
  ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts <plan-dir>` will be run by
  `newton:plan` with task files present; malformed frontmatter fails
  loudly there. Keep every planned task's scope inside the `newton.yml`
  size budget (default 4–16 KB per task file) — if a task cannot be
  described that small, split it in the dependency table now.
  ```

  New:

  ```
  ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts <plan-dir>` will be run by
  `newton:plan` with task files present; malformed frontmatter fails
  loudly there. Keep every planned task's scope inside the
  `.newton/config.json` size budget (default 4–16 KB per task file) —
  if a task cannot be described that small, split it in the dependency
  table now.
  ```

  Verify:

  ```
  grep -nE 'before_write|after_write|before_task|after_task|\.ai/specs|newton\.yml' plugins/newton/skills/brainstorm/SKILL.md
  ```

  Expected output: (nothing — grep exits 1).

- [ ] **Step 2: `plugins/newton/skills/brainstorm/references/interview-guide.md`**

  Two regions change.

  Region A — the "Hook capture questions" section. Old:

  ```
  ## Hook capture questions

  - "Should anything run before task files are written (`before_write`)?
    Output is injected into every writer's context."
  - "Should anything gate task completion (`after_task`) — a test suite,
    a linter, a security scan?"
  - "Any task that must run with your own agent or skills?"
  - For each hook: does failure block the phase (default) or is it
    advisory (`continue_on_error: true`)?
  ```

  New:

  ```
  ## Hook capture questions

  - "Should anything run before task files are written (`before_plan`)?
    Output is injected into every writer's context."
  - "Should anything run once the whole work phase finishes
    (`after_work`) — a test suite, a linter, a security scan? It runs
    once per `newton:work` invocation, not once per task — per-task
    hooks were removed from this vocabulary."
  - "Any task that must run with your own agent or skills?"
  - For each hook: does failure block the phase (default) or is it
    advisory (`continue_on_error: true`)?
  ```

  Region B — the "Prerequisite capture questions" section's first
  bullet. Old:

  ```
  ## Prerequisite capture questions

  - "Does this plan depend on another plan being fully finished first?"
    List `.ai/specs/*/` for the user to pick from rather than asking
    them to recall a folder name.
  ```

  New:

  ```
  ## Prerequisite capture questions

  - "Does this plan depend on another plan being fully finished first?"
    List `.newton/specs/*/` for the user to pick from rather than
    asking them to recall a folder name.
  ```

  Verify:

  ```
  grep -nE 'before_write|after_write|before_task|after_task|\.ai/specs|newton\.yml' plugins/newton/skills/brainstorm/references/interview-guide.md
  ```

  Expected output: (nothing — grep exits 1).

- [ ] **Step 3: `plugins/newton/skills/plan/SKILL.md`**

  Frontmatter `description` changes. Old:

  ```
  description: Use when an approved Newton overview exists and task files must be written — fans out one writer subagent per task (always), auto-verifies with deterministic lint plus per-task verifier agents, runs before_write/after_write hooks, and flips the plan to ready. Never writes implementation code.
  ```

  New:

  ```
  description: Use when an approved Newton overview exists and task files must be written — fans out one writer subagent per task (always), auto-verifies with deterministic lint plus per-task verifier agents, runs before_plan/after_plan hooks and guard-rail generation, and flips the plan to ready. Never writes implementation code.
  ```

  Entry Gate item 2. Old:

  ```
  2. `newton.yml` (if present) parses:
     `node ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts` on any valid plan
     dir surfaces `ConfigError`s — a malformed config stops the run.
  ```

  New:

  ```
  2. `.newton/config.json` (if present) parses:
     `node ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts` on any valid plan
     dir surfaces `ConfigError`s — a malformed config stops the run.
  ```

  The whole `## Pipeline` section is replaced (guard-rail generation
  and knowledge recall are new; `before_write`/`after_write` become
  `before_plan`/`after_plan` and are driven through `run-hooks.ts`
  rather than described as inline hand-rolled logic). Old:

  ```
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
  ```

  New:

  ```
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
  ```

  Verify:

  ```
  grep -nE 'before_write|after_write|before_task|after_task|\.ai/specs|newton\.yml' plugins/newton/skills/plan/SKILL.md
  ```

  Expected output: (nothing — grep exits 1).

- [ ] **Step 4: `plugins/newton/skills/plan/references/writer-prompt.md`**

  Only the trailing context section changes. Old:

  ```
  ## Plan overview

  {{full 000-overview.md body}}

  ## Your skeleton

  {{skeleton}}

  ## before_write hook output

  {{hook outputs, or "none"}}
  ```

  New:

  ```
  ## Plan overview

  {{full 000-overview.md body}}

  ## Your skeleton

  {{skeleton}}

  ## Knowledge recall output

  {{recall.ts output, or "none"}}

  ## before_plan hook output

  {{hook outputs, or "none"}}
  ```

  Verify:

  ```
  grep -nE 'before_write|after_write|before_task|after_task|\.ai/specs|newton\.yml' plugins/newton/skills/plan/references/writer-prompt.md
  ```

  Expected output: (nothing — grep exits 1).

- [ ] **Step 5: `plugins/newton/skills/plan/references/verifier-checklist.md`**

  Item 1 gains a sentence about vocabulary/path currency, so a
  verifier flags stale terms it finds in a task file. Old:

  ```
  1. **Grounding.** Every file path, module, function, CLI flag and
     API the task references either exists in the repo today, is
     produced by a task listed in `requires`, or is created by this
     task itself. Name anything invented.
  ```

  New:

  ```
  1. **Grounding.** Every file path, module, function, CLI flag and
     API the task references either exists in the repo today, is
     produced by a task listed in `requires`, or is created by this
     task itself. Name anything invented. Hook names must be one of
     the four current phase-level points and every spec/config path
     must fall under `.newton/` — flag any pre-v2 hook name or
     spec/config path as invented.
  ```

  Verify:

  ```
  grep -nE 'before_write|after_write|before_task|after_task|\.ai/specs|newton\.yml' plugins/newton/skills/plan/references/verifier-checklist.md
  ```

  Expected output: (nothing — grep exits 1; this file never held the
  old terms, so this run also confirms none were introduced by this
  edit).

- [ ] **Step 6: `plugins/newton/skills/work/SKILL.md`**

  Frontmatter `description`. Old:

  ```
  description: Use when a Newton plan is ready and its tasks must be delivered — computes dispatch waves from the DAG, runs executor subagents in parallel with before_task/after_task hooks, isolates failures (block dependents, keep independent branches running), commits per task, and reports once at the end. The orchestrator never writes implementation code.
  ```

  New:

  ```
  description: Use when a Newton plan is ready and its tasks must be delivered — computes dispatch waves from the DAG, runs executor subagents in parallel bracketed by once-per-run before_work/after_work hooks and guard-rail regeneration, isolates failures (block dependents, keep independent branches running), commits per task, and reports once at the end. The orchestrator never writes implementation code.
  ```

  The `## Entry Gate` section gains guard-rail regeneration, knowledge
  recall, and `before_work` hooks (previously the phase had no hook of
  its own at entry — per-task hooks lived inside the delivery loop
  instead). Old:

  ```
  ## Entry Gate (refuse loudly if any fails)

  1. `node ${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts <PLAN_DIR> --root <ROOT>`
     exits 0 — re-lint always; the plan may have been hand-edited since
     `newton:plan` ran.
  2. Overview `status: ready` (a `done`/`in_progress` plan needs no
     entry; `approved` means `newton:plan` has not run).
  3. Working tree is clean (`git status --porcelain` is empty) — task
     commits must contain only task work.

  Then: `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <PLAN_DIR> overview in_progress`
  ```

  New:

  ```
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
  ```

  The `## Delivery Loop` section loses its per-task hook steps. Old:

  ```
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
  ```

  New:

  ```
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
  ```

  The `## Commit Per Task` section's config reference. Old:

  ```
  If `work.commit_per_task` in `newton.yml` is true (default): after a
  ```

  New:

  ```
  If `work.commit_per_task` in `.newton/config.json` is true (default): after a
  ```

  The `## Wrap-up` section gains `after_work` and notes the automatic
  guard-rail cleanup. Old:

  ```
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

  New:

  ```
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
  ```

  Verify:

  ```
  grep -nE 'before_write|after_write|before_task|after_task|\.ai/specs|newton\.yml' plugins/newton/skills/work/SKILL.md
  ```

  Expected output: (nothing — grep exits 1).

- [ ] **Step 7: `plugins/newton/skills/work/references/executor-prompt.md`**

  The trailing `## before_task hook output` section is deleted
  outright, not renamed — executors no longer receive any task-level
  hook output; the only hook that brackets `newton:work` is the
  once-per-run `before_work`, whose output the orchestrating skill
  already captured and acted on before any executor was dispatched
  (Step 6 above), so there is nothing task-scoped left to inject here.
  The rule sentence that referenced it is also corrected. Old (rules
  list plus trailing sections):

  ```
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

  New:

  ```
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
  ```

  Verify:

  ```
  grep -nE 'before_write|after_write|before_task|after_task|\.ai/specs|newton\.yml' plugins/newton/skills/work/references/executor-prompt.md
  ```

  Expected output: (nothing — grep exits 1).

- [ ] **Step 8: `plugins/newton/skills/work/references/report-template.md`**

  No old vocabulary or path lived in this file, but it is
  incomplete against the new contract: the overview's Error Handling
  section states an `after_*` hook failure "is reported in the phase
  summary" — this template had no place for that. Add a **Hook
  failures** block, grounded in that sentence, between **Blocked
  chains** and **Suggested next actions**. Old:

  ```
      **Blocked chains**
      - 2 → 3 → 5: unblock by fixing task 2, then
        `plan-status.ts <PLAN_DIR> task 2 pending` and re-run newton:work.

      **Suggested next actions**
      - The single most useful thing the user should do first.
  ```

  New:

  ```
      **Blocked chains**
      - 2 → 3 → 5: unblock by fixing task 2, then
        `plan-status.ts <PLAN_DIR> task 2 pending` and re-run newton:work.

      **Hook failures**
      - `after_work` failures (global or per-plan tier), one line
        each: hook name, tier, exit output — the phase result stands,
        no rollback. `before_work` failures never reach this report:
        a failing `before_work` aborts the run at the Entry Gate,
        before Wrap-up (and this template) is ever reached. Omit this
        section entirely when `after_work` passed.

      **Suggested next actions**
      - The single most useful thing the user should do first.
  ```

  Verify:

  ```
  grep -nE 'before_write|after_write|before_task|after_task|\.ai/specs|newton\.yml' plugins/newton/skills/work/references/report-template.md
  ```

  Expected output: (nothing — grep exits 1; this file never held the
  old terms, so this run also confirms none were introduced by this
  edit).

- [ ] **Step 9: Commit.**

  ```bash
  git add plugins/newton/skills/brainstorm/SKILL.md \
    plugins/newton/skills/brainstorm/references/interview-guide.md \
    plugins/newton/skills/plan/SKILL.md \
    plugins/newton/skills/plan/references/writer-prompt.md \
    plugins/newton/skills/plan/references/verifier-checklist.md \
    plugins/newton/skills/work/SKILL.md \
    plugins/newton/skills/work/references/executor-prompt.md \
    plugins/newton/skills/work/references/report-template.md
  git commit -m "docs: repoint Newton skills to .newton/ layout and four-point hook vocabulary"
  ```
