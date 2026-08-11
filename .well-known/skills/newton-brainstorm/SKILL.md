---
name: brainstorm
description: Use when starting any new feature, initiative or plan — interviews the user one question at a time with recommended answers, walks the design tree, and produces an approved Newton plan overview (000-overview.md) with lifecycle hooks and custom executors captured. Never writes implementation code or task files.
model: opus
effort: xhigh
allowed-tools: Read
metadata:
  author: Leonardo <leonardo.falk@hotmail.com>
  created_at: 2026-07-19
  updated_at: 2026-07-26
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

1. **Ground yourself.** Read `.newton/config.json` at the project
   root if it exists (size budgets and hooks live there). Scan
   `.newton/specs/` for related prior plans and read the closest
   ones. Explore the repo enough to ask informed questions.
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
   - lifecycle hooks for this plan (`before_plan`, `after_plan`,
     `before_work`, `after_work`) — each as `skill:<name>` or
     `script:<path>`;
   - custom executors: tasks that should run with the user's own
     `agent:` or required `skills:`;
   - per-task `model:`/`effort:` hints (the cost lever).
   - **prerequisite plans**: does this plan depend on another plan
     being fully `done` before `newton:work` can deliver it? List
     `.newton/specs/*/` directories as a picker rather than asking the
     user to recall exact folder names. Record each as an exact
     folder name in `prerequisites:` — never the `plan:` slug, which
     isn't guaranteed unique. This only gates `newton:work`'s entry,
     never `newton:plan`.
5. **Present the design in sections** scaled to complexity, asking
   after each section whether it is right. Revise until approved.
6. **Write the overview** to
   `.newton/specs/YYYY-MM-DD-<plan-slug>/000-overview.md` (creation
   date, kebab-case slug). Frontmatter: `plan`, `created`, `status: draft`,
   `tasks: <N>`, `hooks:` when any were captured, and
   `prerequisites:` when any were captured. Body: goal,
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
loudly there. Keep every planned task's scope inside the
`.newton/config.json` size budget (default 4–16 KB per task file) —
if a task cannot be described that small, split it in the dependency
table now.
