---
task: 3
slug: readme-feature-sync-newton-yml
requires: [2]
status: pending
model: sonnet
effort: medium
files:
  - README.md
---

# Task Third — README Feature Sync and newton.yml Example

Read `000-overview.md` first.

## Ground-truth note (read before editing)

This task file was authored against `README.md` as it exists **before**
task 2 has run — task 2 is not yet delivered at plan-authoring time. Task
2's scope (per `000-overview.md`) is a directory/structure map and a
Requirements section inserted **near the top of the file, ahead of
`## One-time setup`**. It does not touch the `## Installing Newton`
section or anything below it. Every "before" quote in this task's steps
is anchored inside `## Installing Newton`, so task 2's insertion earlier
in the file does not change whether these quotes match — they should
still be byte-exact when this task actually runs. If a step's "before"
text is not found verbatim in the README at execution time, stop and
re-read the current file rather than forcing the edit.

## Interfaces

- **Consumes (from task 2):** a README whose `## Installing Newton`
  section — the three-skill bullet list (`newton:brainstorm`,
  `newton:plan`, `newton:work`) and the paragraph after it describing
  `newton.yml` — is untouched by task 2's work, since task 2 only adds
  content near the top of the file, ahead of `## One-time setup`. This
  task does not redo or re-verify task 2's structure map or Requirements
  section; it treats them as already in place, further up the file, and
  edits exclusively within `## Installing Newton`.
- **Hands off (to task 4):** a README where `## Installing Newton`'s
  bullet list documents cross-plan prerequisites alongside the three
  skills, and is immediately followed by a concrete inline `newton.yml`
  example using real `defaultConfig()` values. Task 4 (quickstart
  walkthrough) adds a new section of its own elsewhere in the file and
  does not need to re-touch anything this task edits.

## Steps

- [ ] **Step 1: Add the cross-plan prerequisites bullet to the Newton feature list.**

  This documents the feature shipped 2026-07-20 in the
  `newton-cross-plan-prerequisites` plan: a plan's `000-overview.md` may
  declare `prerequisites: [<exact .ai/specs folder name>, ...]`, and
  `newton:work`'s entry gate — via
  `plugins/newton/scripts/lib/prerequisites.ts`'s `checkPrerequisites()`,
  wired into `scripts/lint-plan.ts` — refuses loudly if a named
  prerequisite plan isn't `status: done` yet, naming the blocking plan
  and its actual status in the lint output. The check runs wherever
  `lint-plan.ts` runs — both `newton:plan`'s own deterministic-lint step
  and `newton:work`'s entry gate — so an unmet prerequisite blocks a
  plan from ever reaching `ready`, not just from being delivered. Only
  `newton:brainstorm` is exempt, since it never invokes `lint-plan.ts`.

  Before:

  ````markdown
  - `newton:work` — computes dispatch waves from the task DAG, runs
    executor subagents in parallel with `before_task`/`after_task`
    hooks, isolates failures, commits per task, and reports once at
    the end.

  Newton never writes implementation code; dispatched executors do.
  ````

  After:

  ````markdown
  - `newton:work` — computes dispatch waves from the task DAG, runs
    executor subagents in parallel with `before_task`/`after_task`
    hooks, isolates failures, commits per task, and reports once at
    the end.
  - **Cross-plan prerequisites** — a plan's `000-overview.md` can
    declare `prerequisites: [<exact .ai/specs folder name>, ...]`.
    `plugins/newton/scripts/lib/prerequisites.ts`'s
    `checkPrerequisites()` is wired into `scripts/lint-plan.ts`, which
    runs in both `newton:plan`'s deterministic-lint step and
    `newton:work`'s entry gate, refusing loudly if a named
    prerequisite plan isn't `status: done` yet and naming the blocking
    plan and its current status in the lint output. An unmet
    prerequisite blocks a plan from ever reaching `ready`, not just
    from being delivered. Only `newton:brainstorm` is exempt, since it
    never invokes `lint-plan.ts`.

  Newton never writes implementation code; dispatched executors do.
  ````

- [ ] **Step 2: Replace the `newton.yml` mention with an inline example using real `defaultConfig()` values.**

  The values below are read directly from
  `plugins/newton/scripts/lib/config.ts`'s `defaultConfig()` (verified,
  not assumed): `plan.task_size.warn_kb: 16`, `plan.task_size.fail_kb:
  32`, `plan.rewrite_attempts: 2`, `work.commit_per_task: true`,
  `context_monitor.warn_at: 0.5`, and the `knowledge` block —
  `roots: ['.']`, `exclude_dirs: ['node_modules', '.git', '.newton',
  'dist', 'build']`, `chunk_lines: 60`, `chunk_overlap: 10`,
  `default_top_k: 8`. `loadConfig()` catches `ENOENT` on
  `newton.yml` and falls back to exactly this shape, which is why no
  `newton.yml` file is created in this repo — the README documents it
  inline instead.

  Before:

  ````markdown
  Newton never writes implementation code; dispatched executors do.
  Project-level settings live in an optional `newton.yml` at the
  consuming project's root (size budgets, rewrite attempts,
  commit-per-task, context-monitor threshold).
  ````

  After:

  ````markdown
  Newton never writes implementation code; dispatched executors do.
  Project-level settings live in an optional `newton.yml` at the
  consuming project's root (size budgets, rewrite attempts,
  commit-per-task, context-monitor threshold).

  No `newton.yml` file is checked into this repo —
  `plugins/newton/scripts/lib/config.ts`'s `loadConfig()` catches
  `ENOENT` on that path and falls back to `defaultConfig()`, so an
  absent file is a supported, fully-defaulted state rather than an
  error. The example below is exactly that default, spelled out as a
  real `newton.yml` you can drop in and edit selectively —
  `mergeConfig()` only overrides the keys you set and keeps the rest
  at these defaults:

  ```yaml
  plan:
    task_size:
      warn_kb: 16
      fail_kb: 32
    rewrite_attempts: 2
  work:
    commit_per_task: true
  context_monitor:
    warn_at: 0.5
  knowledge:
    roots:
      - .
    exclude_dirs:
      - node_modules
      - .git
      - .newton
      - dist
      - build
    chunk_lines: 60
    chunk_overlap: 10
    default_top_k: 8
  ```
  ````

- [ ] **Step 3: Commit.**

  Stage `README.md` and commit with:

  ```
  docs: sync Newton feature list and document newton.yml defaults

  Adds the cross-plan prerequisites feature (shipped 2026-07-20) to
  the Newton bullet list and an inline newton.yml example using the
  real defaultConfig() values from scripts/lib/config.ts. No
  newton.yml file is created — the config loader already falls back
  to defaultConfig() on ENOENT.

  Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
  ```
