---
task: 4
slug: readme-quickstart-walkthrough
requires: [3]
status: pending
model: sonnet
effort: medium
files:
  - README.md
---

# Task Fourth — README Quickstart Walkthrough

Read `000-overview.md` first.

## Interfaces

**Consumes (from Task 3):** `README.md` after task 3's feature-sync and
`newton.yml` additions — task 3 extends the Newton bullet list (cross-
plan prerequisites) and appends an inline `newton.yml` example
somewhere after the `Newton never writes implementation code...`
paragraph and before the `## Knowledge retrieval (newton-knowledge)`
section header. This task does not depend on the exact shape of that
addition: the edit below anchors only on the
`## Knowledge retrieval (newton-knowledge)` header line itself, which
is stable regardless of what task 3 inserted above it. Everything task
2 and task 3 added stays untouched above this task's insertion point.

**Hands off (to Task 5):** `README.md` with a new
`## Quickstart Walkthrough` section inserted immediately before the
`## Knowledge retrieval (newton-knowledge)` section, and that
Knowledge retrieval section itself completely unchanged in content and
in position — still the section immediately following the Quickstart
Walkthrough, still starting with the exact header
`## Knowledge retrieval (newton-knowledge)` — so task 5 can locate and
extend it without first searching the file for where it moved to.

## Steps

- [ ] **Step 1: Insert the `## Quickstart Walkthrough` section immediately before the `## Knowledge retrieval (newton-knowledge)` section.**

  Before (exact text currently in `README.md`):

  ```
  ## Knowledge retrieval (newton-knowledge)
  ```

  After (exact text — the new section fully replaces the line above,
  ending with the same header, unchanged, so the Knowledge retrieval
  section keeps its content and position):

  `````
  ## Quickstart Walkthrough

  A worked example, start to finish. Suppose you want to add a
  `/healthz` endpoint that checks database connectivity to a
  hypothetical service in this repo. The three slash-command lines
  below are typed into an active `claude` session, not run in a shell.

  **1. Brainstorm**

  ```
  /newton:brainstorm add a /healthz endpoint that checks DB connectivity
  ```

  Newton reads `newton.yml` if present, scans `.ai/specs/` for related
  prior plans, and interviews you one question at a time, each with a
  recommended answer:

  ```
  Claude: Should /healthz check only the DB, or also downstream
  services (cache, queue)? Recommended: DB only — narrowest scope;
  add downstream checks in a follow-up plan if paging needs it.
  You: DB only.
  ```

  After a few rounds covering lifecycle hooks, custom executors, and
  prerequisite plans, Claude presents the design in sections you
  approve one at a time, then writes:

  ```
  .ai/specs/2026-07-21-healthz-endpoint/000-overview.md
  ```

  with `status: draft`. On your explicit approval of the written file,
  it flips to `status: approved` via `plan-status.ts` and tells you the
  plan is ready for `newton:plan`.

  **2. Plan**

  ```
  /newton:plan .ai/specs/2026-07-21-healthz-endpoint
  ```

  Newton derives one skeleton per task from the overview's dependency
  table, runs any `before_write` hooks, then fans out one writer
  subagent per task — always, no threshold — producing files such as:

  ```
  .ai/specs/2026-07-21-healthz-endpoint/001-db-ping-util.md
  .ai/specs/2026-07-21-healthz-endpoint/002-healthz-route.md
  .ai/specs/2026-07-21-healthz-endpoint/003-integration-test.md
  ```

  It runs `scripts/lint-plan.ts` against the whole plan directory,
  dispatches one verifier subagent per task file, and rewrites (up to
  `plan.rewrite_attempts` from `newton.yml`, default 2) any task that
  fails lint or verification. Once every task is clean, it runs any
  `after_write` hooks and flips the overview to `status: ready`,
  reporting the task table — number, slug, requires, wave.

  **3. Work**

  ```
  /newton:work .ai/specs/2026-07-21-healthz-endpoint
  ```

  Newton re-lints the plan, checks the working tree is clean, flips the
  overview to `in_progress`, then repeatedly asks
  `scripts/plan-waves.ts --next` for the next dispatchable task
  numbers. Tasks in the same wave with no dependency between them run
  in parallel; each dispatches one executor subagent, with
  `before_task`/`after_task` hooks running around it. A task that fails
  is marked `failed`, its dependents cascade to `blocked`, and every
  unrelated branch keeps running. Each task that finishes clean gets
  its own commit — one task, one commit, never batched. Once every
  task is `done`, the overview flips to `done` and Newton produces one
  consolidated report at the end, not a drip-feed during the run.

  ## Knowledge retrieval (newton-knowledge)
  `````

- [ ] **Step 2: Verify placement and commit.**

  Confirm the new `## Quickstart Walkthrough` section sits directly
  between the paragraph task 3 left in place and the
  `## Knowledge retrieval (newton-knowledge)` header — no reordering of
  any other section, no edits outside this insertion.

  Stage `README.md` and commit with:

  ```
  docs: add a worked brainstorm-plan-work quickstart to the README

  Gives new readers a concrete end-to-end example of the
  brainstorm/plan/work cycle instead of only the abstract feature list.

  Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
  ```
