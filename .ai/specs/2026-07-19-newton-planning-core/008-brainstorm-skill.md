---
task: 8
slug: brainstorm-skill
requires: [6]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/skills/brainstorm/SKILL.md
  - plugins/newton/skills/brainstorm/references/interview-guide.md
---

# Task Eight — newton:brainstorm skill

Read `000-overview.md` first. Requires Task 6 (`plan-status.ts`, used
for the approval flip).

Prose only — no TypeScript in this task. Copy the file contents below
exactly; they are the deliverable.

- [ ] **Step 1: Create `plugins/newton/skills/brainstorm/SKILL.md`**

```markdown
---
name: brainstorm
description: Use when starting any new feature, initiative or plan — interviews the user one question at a time with recommended answers, walks the design tree, and produces an approved Newton plan overview (000-overview.md) with lifecycle hooks and custom executors captured. Never writes implementation code or task files.
model: opus
effort: high
author: Leonardo <leonardo.falk@hotmail.com>
created_at: 2026-07-19
updated_at: 2026-07-19
---

# Newton Brainstorm

Turn an idea into an approved plan overview. You interview, you
design, you write exactly one file: the overview. Task files belong to
`newton:plan`; implementation belongs to executors dispatched by
`newton:work`.

**Before interviewing, read `references/interview-guide.md` in this
skill's directory.**

## Hard Gates

- Never write implementation code, scaffolding, or task files.
- Never skip the interview, even for "simple" ideas — small ideas get
  short interviews, not zero interviews.
- The overview is written only after the user approves the design in
  conversation, and `status` flips to `approved` only after the user
  approves the written file.

## Process

1. **Ground yourself.** Read `newton.yml` at the project root if it
   exists (size budgets live there). Scan `.ai/specs/` for related
   prior plans and read the closest ones. Explore the repo enough to
   ask informed questions.
2. **Scope check.** If the idea spans multiple independent
   subsystems, say so immediately and split it: one plan per
   subsystem, brainstormed one at a time. Do not refine details of an
   idea that needs decomposition first.
3. **Interview.** One question at a time, each with your recommended
   answer and why. Challenge assumptions; surface contradictions with
   existing decisions the moment you see them. Walk the design tree
   branch by branch (the guide has the question patterns). Research
   the 5 W's before committing to the 2 H's.
4. **Capture Newton-specific decisions.** During the interview,
   explicitly ask about and record:
   - lifecycle hooks for this plan (`plan.before_write`,
     `plan.after_write`, `work.before_task`, `work.after_task`) —
     each as `skill:<name>` or `script:<path>`;
   - custom executors: tasks that should run with the user's own
     `agent:` or required `skills:`;
   - per-task `model:`/`effort:` hints (the cost lever).
5. **Present the design in sections** scaled to complexity, asking
   after each section whether it is right. Revise until approved.
6. **Write the overview** to
   `.ai/specs/YYYY-MM-DD-<plan-slug>/000-overview.md` (creation date,
   kebab-case slug). Frontmatter: `plan`, `created`, `status: draft`,
   `tasks: <N>`, and `hooks:` when any were captured. Body: goal,
   non-goals, decisions table with rationale, architecture (mermaid,
   C4-first), and a task dependency-order table (number, slug,
   requires, files touched). No executable steps — the overview is
   context, not instructions.
7. **Ask the user to review the written file.** On explicit approval,
   flip it:

   `node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-status.ts <plan-dir> overview approved`

8. **Hand off:** tell the user the plan is ready for `newton:plan`.

## Output Contract

The overview must parse cleanly: `node
${CLAUDE_PLUGIN_ROOT}/scripts/lint-plan.ts <plan-dir>` will be run by
`newton:plan` with task files present; malformed frontmatter fails
loudly there. Keep every planned task's scope inside the `newton.yml`
size budget (default 4–16 KB per task file) — if a task cannot be
described that small, split it in the dependency table now.
```

- [ ] **Step 2: Create `plugins/newton/skills/brainstorm/references/interview-guide.md`**

```markdown
# Interview Guide

Load on demand from `newton:brainstorm`. Non-deterministic craft lives
here; the skill body stays procedural.

## Cadence rules

- One question per message. If a topic needs three questions, that is
  three messages.
- Every question ships with a recommended answer and the reason.
  "What do you want?" is not an interview question.
- Prefer multiple choice (2–4 options, trade-offs stated); open-ended
  only when the option space is genuinely unknown.
- Do not fold on pushback without new information. State reason,
  alternative, and risks when you disagree.
- When an answer contradicts an earlier decision, a committed file, or
  a global rule, surface the contradiction before asking anything
  else.

## Design-tree walk

Resolve decisions in dependency order — a branch is blocked until its
parent is decided. Typical order:

1. Scope: one plan or several? What is explicitly out?
2. Entry state: what exists today (files, prior specs, constraints)?
3. Format/contract decisions that everything else consumes.
4. Behavior per phase, including failure policy.
5. Customization: hooks, custom executors, model/effort hints.
6. Testing and verification strategy.

## 5 W's before 2 H's

What, why, where, when, who — validated against the real repo, not
assumed — before how and how much. Hypotheses about existing code are
verified by reading it, never by memory.

## Task sizing questions

- Can a subagent execute this task given only the overview and its
  task file? If not, what is missing from the overview?
- Is each task's deliverable independently reviewable and testable?
- Does any task exceed the size budget (default warn 16 KB)? Split it.
- Do two parallel-wave tasks touch the same file? Add a dependency or
  merge them.

## Hook capture questions

- "Should anything run before task files are written (`before_write`)?
  Output is injected into every writer's context."
- "Should anything gate task completion (`after_task`) — a test suite,
  a linter, a security scan?"
- "Any task that must run with your own agent or skills?"
- For each hook: does failure block the phase (default) or is it
  advisory (`continue_on_error: true`)?
```

- [ ] **Step 3: Validate against the real plugin validator**

Run: `claude plugin validate --strict plugins/newton`
Expected: `✔ Validation passed` (custom frontmatter keys were
probe-validated on 2026-07-19; if this ever regresses, nest the custom
keys under a single `metadata:` map and re-run).

- [ ] **Step 4: Commit**

```bash
git add plugins/newton/skills/brainstorm/
git commit -m "$(cat <<'EOF'
feat: add newton:brainstorm skill with interview guide

Interview-driven overview authoring: one question at a time, design
tree walk, hook and custom-executor capture, approval status flip.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
