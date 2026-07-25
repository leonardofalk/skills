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
5. Customization: hooks, custom executors, model/effort hints,
   prerequisite plans.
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

- "Should anything run before task files are written (`before_plan`)?
  Output is injected into every writer's context."
- "Should anything run once the whole work phase finishes
  (`after_work`) — a test suite, a linter, a security scan? It runs
  once per `newton:work` invocation, not once per task — per-task
  hooks were removed from this vocabulary."
- "Any task that must run with your own agent or skills?"
- For each hook: does failure block the phase (default) or is it
  advisory (`continue_on_error: true`)?

## Prerequisite capture questions

- "Does this plan depend on another plan being fully finished first?"
  List `.newton/specs/*/` for the user to pick from rather than
  asking them to recall a folder name.
- Record the exact folder name, not the plan slug — folder names are
  unique by construction (the filesystem enforces it), slugs are not.
- This only gates `newton:work`'s entry, never `newton:plan` —
  authoring a dependent plan's tasks doesn't require its prerequisite
  to be finished yet.
