---
plan: newton-cross-plan-prerequisites
created: 2026-07-20
status: approved
tasks: 5
---

# Newton Cross-Plan Prerequisites — Design

**Status:** Approved
**Date:** 2026-07-20
**Author:** Leonardo (design captured by Claude via superpowers:brainstorming)

## Goal

Let a Newton plan declare that another plan must be fully `done`
before `newton:work` will deliver it, and have that checked by a
script — not left as prose a human has to remember to read. This
closes a gap that surfaced tonight for real: sub-project C
(`newton-knowledge-server`) was written to depend on sub-project A
(`newton-planning-core`)'s `config.ts`/`plan.ts`/`frontmatter.ts`
contracts, and nothing but a manually-written paragraph and a human
happening to check would have caught it if the two had been executed
out of order.

## Non-Goals

- **No recursive auto-execution.** `newton:work` never automatically
  runs a prerequisite plan on your behalf — it refuses loudly and
  tells you which plan to run first. Genuinely unattended multi-plan
  overnight execution (auto-chaining) is a bigger feature (nested
  failure handling, cross-plan cycle detection, combined reporting)
  deferred until there's a real need for it.
- **No gating of `newton:plan`.** Authoring a dependent plan's task
  files doesn't require its prerequisite to be finished — that's
  exactly what happened tonight (C's 12 task files were written while
  A was still mid-implementation) and it was fine. Only `newton:work`'s
  entry gate checks prerequisites.
- **No global plan-slug uniqueness enforcement.** Sidestepped entirely
  by referencing prerequisites by their exact `.ai/specs/` folder name
  (filesystem-unique by construction) rather than by the `plan:` slug
  field (not guaranteed unique).

## Decisions

| # | Question | Decision | Why |
| - | -------- | -------- | --- |
| 1 | Gate vs. orchestrator | Gate only — `newton:work` refuses loudly if a prerequisite isn't `done`, never auto-runs it | Matches Newton's existing philosophy ("every phase transition is gated by a script, not by agent judgment"); recursive execution is real added complexity (nested failure semantics, cycle detection) not yet justified |
| 2 | Reference format | Exact `.ai/specs/` folder name (e.g. `2026-07-19-newton-planning-core`), not the `plan:` slug | A slug-based lookup is ambiguous if two plans ever reuse the same slug (nothing today prevents that) — filesystem folder names are unique by construction. The ergonomic cost (recalling an exact name) is mitigated by `newton:brainstorm` listing existing plans as a picker instead of asking the user to type from memory |
| 3 | Which phase is gated | `newton:work` only | Authoring doesn't need the prerequisite finished, only delivery does — confirmed by tonight's own session order (C authored while A was still executing) |
| 4 | Where this plan lives | Standalone new plan, not appended as a 13th task inside A's already-finished folder | A shipped at 12/12 tasks tonight (commit `ab4d6f1`, plugin version `0.2.0`); reopening its overview to bump `tasks: 12 → 13` retroactively rewrites finished history. This plan modifies A's code the same way C already does (C also edits `config.ts` without living inside A's folder) — consistent precedent |
| 5 | Structural vs. semantic validation | `prerequisites: string[]` is validated for *shape* (non-empty strings) in `plan.ts`, defaulting to `[]`; *existence and status* are checked separately, at lint time | `plan.ts`'s frontmatter parser is a pure function with no filesystem access by design (mirrors how hooks are structurally parsed there but hook *execution* happens elsewhere). Checking whether a named plan exists and is done needs to read another directory — that belongs in a new module, not the pure parser |
| 6 | New module vs. folding into `lint.ts` | New `scripts/lib/prerequisites.ts`, called from `lint-plan.ts` alongside `lintPlan()`, not merged into `lintPlan()` itself | `lintPlan()` is currently a pure function over already-loaded data with zero I/O (`(plan, config) => findings`). Prerequisite-checking necessarily does its own directory load of a *different* plan. Keeping that impure, I/O-touching logic out of the pure lint function preserves `lintPlan`'s existing unit-testability (feed it data, no filesystem needed) |
| 7 | Wiring into `newton:work` | None needed — the check rides `lint-plan.ts`, and `work/SKILL.md`'s entry gate already re-lints unconditionally | Zero prose changes to the `work` skill. This is the cleanest possible integration: an already-existing "always re-lint" gate just gets one more thing to check |
| 8 | A's own status is stale | Backfill A's task/overview statuses to `done` via `plan-status.ts` as part of this plan's proof task, since A was built with `subagent-driven-development` before Newton's own tooling existed to build itself | Discovered directly while designing this plan: A's `000-overview.md` still says `status: approved` despite all 12 tasks being implemented, tested, and committed. Without backfilling, this feature's own first real-world check would incorrectly block on A. This is exactly the kind of drift the feature exists to catch |

## Architecture

```mermaid
flowchart LR
    OV["000-overview.md\nprerequisites: [...]"] --> PT["plan.ts\nparseOverviewFrontmatter\n(shape only, defaults [])"]
    PT --> PD["PlanDir.overview.prerequisites"]
    PD --> PC["prerequisites.ts\ncheckPrerequisites(plan, root)"]
    PC -->|"loadPlanDir on each\nnamed folder"| OTHER["another plan's\n000-overview.md"]
    PC -->|"LintFinding[]\n(error if missing or not done)"| LP["lint-plan.ts\n(merges with lintPlan findings)"]
    LP -->|"exit 0/1"| WG["newton:work entry gate\n(already re-lints — no change)"]
```

Nothing in `newton:plan` or the delivery loop itself changes. The only
new runtime surface is `prerequisites.ts` plus the one-line merge in
`lint-plan.ts`'s `main()`.

## Plan Format & Schemas

`OverviewFrontmatter` (`types.ts`) gains one field:

```ts
export interface OverviewFrontmatter {
  plan: string; created: string; status: PlanStatus; tasks: number; hooks: PhaseHooks;
  prerequisites: string[];
}
```

Overview frontmatter example:

```yaml
---
plan: newton-knowledge-server
created: 2026-07-20
status: approved
tasks: 12
prerequisites:
  - 2026-07-19-newton-planning-core
---
```

`LintFinding` (already defined in `lint.ts`) is reused verbatim —
`checkPrerequisites` returns the same `{severity, file, message}[]`
shape `lintPlan` does, so `lint-plan.ts` just concatenates both
arrays before the existing error-count gate.

## Repository Layout (changes only)

```
plugins/newton/
├── scripts/
│   ├── lib/
│   │   ├── types.ts                  # +prerequisites field
│   │   ├── plan.ts                   # +parse/validate prerequisites
│   │   └── prerequisites.ts          # NEW — checkPrerequisites()
│   └── lint-plan.ts                  # +merge checkPrerequisites findings
├── skills/
│   └── brainstorm/
│       ├── SKILL.md                  # +capture prerequisites during interview
│       └── references/
│           └── interview-guide.md    # +prerequisite capture questions
└── tests/
    ├── plan-model.test.ts            # +prerequisites parsing tests
    ├── prerequisites.test.ts         # NEW
    └── lint.test.ts                  # +CLI prerequisite-gate tests
```

## Error Handling

- A missing or unparseable prerequisite directory is a loud lint
  error naming the declared folder name and the underlying reason
  (`PlanValidationError` issues joined, or the raw error message) —
  never a silent skip.
- A prerequisite that exists but isn't `done` yet is a loud lint
  error naming the folder, its `plan:` slug, and its actual current
  status, so the message alone tells you what to go run.
- Both finding kinds attach to the *dependent* plan's own overview
  file (`plan.overviewFile`), not the prerequisite's — they are
  findings about what's blocking *this* plan.

## Testing Strategy

- **Unit** — `parseOverviewFrontmatter`: defaults `prerequisites` to
  `[]`, accepts a valid string array, rejects non-array/empty-string
  entries (extends `plan-model.test.ts`). `checkPrerequisites`: no
  findings when no prerequisites declared, done, or with mixed
  done/not-done entries; a finding naming the exact reason for a
  missing directory (`prerequisites.test.ts`, `mkdtempSync`-based
  fixtures, matching the existing `writePlanDir` helper pattern).
- **Integration/CLI** — extends `lint.test.ts`'s existing
  `execFileSync`-based CLI section: a temp project root with a real
  `.ai/specs/` prerequisite directory and a dependent plan pointing at
  it via `--root`, covering done (exit 0), not-done (exit 1, message
  names the status), and missing (exit 1, message says so).
- **Real-world proof** — task 5 backfills A's actual status to `done`
  and adds a real `prerequisites:` entry to C's actual, already-
  committed overview, then runs the real CLI against both real plan
  directories and confirms `plan lint: OK`. Not a fixture — the exact
  case that motivated this plan, made to pass for real.

## Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task.

**Tech Stack:** Same as A and C — zero-dependency TypeScript, Node ≥
24 type stripping, `node:test` + `node:assert`.

### Global Constraints

- Zero runtime npm dependencies (unchanged).
- Every commit message: `<type>: <description>` (≤72 chars), body ends
  with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- Coverage gate: `make test` enforces ≥95% line/function coverage over
  `plugins/newton/scripts/**` — this plan's additions are covered by
  the same gate A and C already contribute to.

### Task Dependency Order

| Task | Slug | Requires | Wave |
| ---- | ---- | -------- | ---- |
| 1 | schema | — | 1 |
| 2 | prerequisites-check | 1 | 2 |
| 3 | brainstorm-capture | 1 | 2 |
| 4 | lint-wiring | 2 | 3 |
| 5 | retrofit-c | 1, 2, 3, 4 | 4 |

## Follow-ups (outside this plan)

- **Recursive auto-execution** (Non-Goal) — if unattended multi-plan
  overnight runs become a real, recurring need, revisit as its own
  design with nested failure/reporting semantics.
- **Global plan-slug uniqueness** (Decision 2's rejected alternative)
  — only worth it if the exact-folder-name reference format proves
  too unergonomic in practice.
