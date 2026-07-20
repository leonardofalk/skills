---
task: 9
slug: plan-skill
requires: [5, 6]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/skills/plan/SKILL.md
  - plugins/newton/skills/plan/references/writer-prompt.md
  - plugins/newton/skills/plan/references/verifier-checklist.md
---

# Task Nine — newton:plan skill

Read `000-overview.md` first. Requires Tasks 5 and 6 (lint and status
CLIs, referenced by exact command).

Prose only. Copy the file contents below exactly.

- [ ] **Step 1: Create `plugins/newton/skills/plan/SKILL.md`**

```markdown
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
```

- [ ] **Step 2: Create `plugins/newton/skills/plan/references/writer-prompt.md`**

```markdown
# Writer Subagent Prompt Template

Fill every `{{...}}` slot; send the result as the subagent's task.

---

You are writing ONE task file of a Newton plan. You write the plan
file only — never implementation code, never other files.

Write `{{PLAN_DIR}}/{{NNN}}-{{slug}}.md` with exactly this frontmatter
shape, then the body:

    ---
    task: {{N}}
    slug: {{slug}}
    requires: {{requires}}
    status: pending
    {{optional model/effort/agent/skills lines from the skeleton}}
    files:
    {{files as "  - path" lines}}
    ---

Body requirements:

- Title: `# Task {{HumanizedOrdinal}} — {{title}}`, then "Read
  `000-overview.md` first."
- An **Interfaces** section: exact names/signatures this task consumes
  from its `requires` and produces for its dependents.
- Checkbox steps (`- [ ] **Step N: ...**`) that are each one action:
  write failing test → run (expected failure quoted) → implement →
  run (expected pass) → commit. Every code step shows the complete
  code; every command shows its expected output.
- No placeholders: no TBD, TODO, FIXME, "implement later", no
  "similar to task N". If you cannot specify something concretely,
  say so in your reply instead of writing a vague step.
- Hard size budget: stay under {{warn_kb}} KB.

Ground truth you may rely on (and nothing else):

## Plan overview

{{full 000-overview.md body}}

## Your skeleton

{{skeleton}}

## before_write hook output

{{hook outputs, or "none"}}
```

- [ ] **Step 3: Create `plugins/newton/skills/plan/references/verifier-checklist.md`**

```markdown
# Verifier Checklist

You are verifying ONE Newton task file against its plan overview. You
change nothing; you return findings.

Check, in order:

1. **Grounding.** Every file path, module, function, CLI flag and
   API the task references either exists in the repo today, is
   produced by a task listed in `requires`, or is created by this
   task itself. Name anything invented.
2. **Runnability.** Every command would run as written (correct
   binary, flags, paths, working directory). Quote any that would
   not, with the reason.
3. **Contract fidelity.** Names and signatures in the Interfaces
   section match the overview and the task's dependencies exactly —
   report near-miss naming drift (`clearLayers` vs `clearFullLayers`).
4. **Consistency with the overview.** The task does what the
   dependency table says it does — no scope creep into other tasks'
   files, no missing deliverable.
5. **Step completeness.** Each code step contains real code; each
   test step has a concrete expected outcome; the commit step stages
   exactly the task's files.

Reply format:

- `PASS` — nothing found; or
- `FINDINGS:` followed by a numbered list, each item: severity
  (`blocking`/`minor`), the exact quote or path, and why it fails.
  Blocking = an executor following the file verbatim would produce
  wrong or non-working output.
```

- [ ] **Step 4: Validate**

Run: `claude plugin validate --strict plugins/newton`
Expected: `✔ Validation passed`

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/skills/plan/
git commit -m "$(cat <<'EOF'
feat: add newton:plan skill with writer and verifier references

Always-fan-out task authoring: skeletons, hook injection, parallel
writers, lint + verifier gates, bounded targeted rewrite loop.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
