---
plan: documentation-improvement
created: 2026-07-20
status: in_progress
tasks: 6
hooks:
  work:
    after_task:
      - uses: script:plugins/newton/scripts/check-doc-links.ts
        continue_on_error: false
---

# Documentation Improvement — Design

**Status:** Approved
**Date:** 2026-07-20
**Author:** Leonardo (design captured by Claude via newton:brainstorm)

## Goal

Close verified documentation gaps in `README.md` — no project-structure
map, a stale Newton feature list, a `newton.yml` that's referenced but
never shown, no worked quickstart, no explanation of how
`newton-knowledge` actually works — while using this plan itself as
the end-to-end validation of the Newton pipeline (`brainstorm` →
`plan` → `work`) on real, non-Newton-infrastructure content. Every
prior plan in `.ai/specs/` built or extended Newton's own machinery;
this is the first plan that exercises the finished pipeline on
something else.

## Non-Goals

- **`CLAUDE.md`, `AGENTS.md`, `.ai/rules/code-style.md`** — read during
  grounding, no gaps worth fixing found. `CLAUDE.md` is a correct
  1-line `@AGENTS.md` cascade include; padding it would violate KISS
  for no reader benefit.
- **LICENSE, CONTRIBUTING.md, `plugins/newton/hooks/` docs, spec-status
  hygiene** — real gaps found during grounding, explicitly declined
  when scoping (see Follow-ups).
- **"Temporary/self-deleting hooks" as a Newton feature** — proposed
  mid-interview, rejected for this plan. It's a change to Newton's
  hook _execution contract_ (`plugins/newton/scripts/lib/plan.ts`,
  `work`/`brainstorm` skill dispatch) — a different subsystem than
  `README.md`. It also cuts against Newton's own reproducibility goal:
  a verification script that deletes itself after one run leaves a
  commit showing a gate passed with no way to re-run or audit what
  "passing" meant. See Follow-ups.
- **Flipping `newton-knowledge-server`'s stale `status: approved` →
  `done`** — found during grounding (all 12 tasks are implemented,
  tested, and committed per session history), explicitly left alone at
  the user's call. Not wired as a `prerequisites:` gate either — this
  plan proceeds independently of that plan's status.
- **Creating an actual `newton.yml` file** — the config loader already
  falls back to `defaultConfig()` on `ENOENT`
  (`plugins/newton/scripts/lib/config.ts`), so a real file changes no
  behavior. Task 3 documents an accurate inline example instead.

## Decisions

| #   | Question                   | Decision                                                                                                                                                   | Why                                                                                                                                                                                                                      |
| --- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Doc scope                  | Root-level docs only                                                                                                                                       | Narrowest, fastest E2E cycle through Newton; in practice only `README.md` had real gaps                                                                                                                                  |
| 2   | Task sequencing            | Strict dependency chain — every task `requires` the previous, one task per wave                                                                            | `newton:work` runs same-wave tasks as parallel subagents with **no worktree isolation** (verified: `work/SKILL.md` has no isolation step) — parallel edits to one file would race                                        |
| 3   | Verification approach      | Deterministic path/link-existence check (task 6, via the new hook script) + a fresh-read accuracy-review subagent                                          | A links-only check gives false confidence about stale claims; a nested live `brainstorm` dry-run was rejected as redundant — this whole plan going through `brainstorm→plan→work` already **is** the E2E proof           |
| 4   | Hook                       | `work.after_task`: `script:plugins/newton/scripts/check-doc-links.ts`, blocking (`continue_on_error: false`), on every task                                | Catches a broken reference at the task that introduced it instead of only at the final task                                                                                                                              |
| 5   | `doc-links.ts` location    | `plugins/newton/scripts/lib/doc-links.ts` (logic) + `plugins/newton/scripts/check-doc-links.ts` (CLI) + `plugins/newton/tests/doc-links.test.ts`, full TDD | Inherits the Makefile's existing `--test-coverage-include='plugins/newton/scripts/lib/**'` 95% gate automatically; matches the repo's existing lib/CLI split (`lint.ts`/`lint-plan.ts`, `status.ts`/`plan-status.ts`)    |
| 6   | `newton.yml` in the README | Inline example using real values read from `config.ts`'s `defaultConfig()`, no file created                                                                | Verified against code, not memory: `plan.task_size.{warn_kb:16,fail_kb:32}`, `plan.rewrite_attempts:2`, `work.commit_per_task:true`, `context_monitor.warn_at:0.5`, plus the `knowledge` block (`default_top_k:8`, etc.) |
| 7   | Model/effort per task      | `sonnet`/`medium` for the 4 README-editing tasks, `sonnet`/`high` for the script+TDD task                                                                  | README edits are low-complexity writing; the script involves real logic and tests, matching the effort tier `plan`/`work` skills already use for code                                                                    |
| 8   | Prerequisites              | None declared                                                                                                                                              | User's call — this plan does not gate on `newton-knowledge-server`'s status                                                                                                                                              |

## Architecture

```mermaid
flowchart TD
    T1["Task 1: doc-links-script\nplugins/newton/scripts/lib/doc-links.ts\n+ CLI + tests (TDD)"]
    H["work.after_task hook\ncheck-doc-links.ts\n(blocking)"]
    T2["Task 2: readme-structure-prerequisites"]
    T3["Task 3: readme-feature-sync-newton-yml"]
    T4["Task 4: readme-quickstart-walkthrough"]
    T5["Task 5: readme-knowledge-graph-internals"]
    T6["Task 6: e2e-verification\nlink check + accuracy review"]

    T1 --> T2 --> T3 --> T4 --> T5 --> T6
    H -.gates.-> T2
    H -.gates.-> T3
    H -.gates.-> T4
    H -.gates.-> T5
    H -.gates.-> T6
```

Everything after task 1 targets the same file (`README.md`), which is
why the chain is fully linear rather than fanning out — there is no
independent branch to run in parallel.

## What Each README Addition Covers

- **Task 2 — structure + prerequisites.** A directory map
  (`plugins/`, `.ai/specs/`, `.newton/`, `scripts/`) and a Requirements
  section (Node ≥ 24, Claude Code) placed near the top, ahead of the
  setup commands that currently open the file cold.
- **Task 3 — feature sync + `newton.yml`.** Adds cross-plan
  prerequisites to Newton's bullet list (shipped
  2026-07-20, currently undocumented at the README level) and an
  inline `newton.yml` example using the real `defaultConfig()` values.
- **Task 4 — quickstart.** A worked `brainstorm → plan → work` example
  — what a session actually looks like, which nothing in the README
  currently shows.
- **Task 5 — knowledge-graph internals.** Extends the existing
  "Knowledge retrieval (newton-knowledge)" section with how indexing
  actually works (SQLite + FTS5 BM25, entity types indexed, when
  `reindex` runs vs. staying stale) and what/when data is collected —
  explicitly, that everything stays local (`.newton/knowledge.db`
  relative to `projectRoot`), nothing leaves the machine.

## Task Dependency Order

| Task | Slug                             | Requires | Wave | Files touched                                                                                                                    |
| ---- | -------------------------------- | -------- | ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1    | doc-links-script                 | —        | 1    | `plugins/newton/scripts/lib/doc-links.ts`, `plugins/newton/scripts/check-doc-links.ts`, `plugins/newton/tests/doc-links.test.ts` |
| 2    | readme-structure-prerequisites   | 1        | 2    | `README.md`                                                                                                                      |
| 3    | readme-feature-sync-newton-yml   | 2        | 3    | `README.md`                                                                                                                      |
| 4    | readme-quickstart-walkthrough    | 3        | 4    | `README.md`                                                                                                                      |
| 5    | readme-knowledge-graph-internals | 4        | 5    | `README.md`                                                                                                                      |
| 6    | e2e-verification                 | 5        | 6    | none expected (produces a verification report)                                                                                   |

## Follow-ups (outside this plan)

- **Temporary/self-deleting hooks.** Raised mid-interview as a
  proposed Newton feature: hooks scoped to a single plan's
  `brainstorm`/`work` run that remove themselves afterward. Rejected
  for this plan (wrong subsystem, hurts reproducibility — see
  Non-Goals). If this becomes a real recurring need, it deserves its
  own `newton:brainstorm` session covering how it interacts with
  `newton:work` resuming a failed task once the gate tool is gone, and
  whether `plan.ts`'s `HookEntry` schema needs a `temporary: true`
  field.
- **LICENSE / CONTRIBUTING.md / `plugins/newton/hooks/` docs.** Real
  gaps found during grounding, declined for this plan's scope
  (root-level only). Candidate for a future, separately-scoped docs
  plan.
- **`newton-knowledge-server`'s stale `status: approved`.** Left alone
  per the user's explicit call. A one-line `plan-status.ts` fix
  whenever someone wants to do it; not blocking anything today.
