---
plan: blender-fdm-contract-plan-repairs
created: 2026-09-14
status: in_progress
tasks: 3
prerequisites:
  - 2026-09-08-blender-mcp-foundation
---

# Blender FDM — Contract Plan Repairs

## Goal

Repair the three remaining specification defects in
2026-09-12-blender-fdm-contracts so it can be marked ready without changing
plugin implementation files. This overview is a planning repair only.

## Non-goals

- No TypeScript, Blender, MCP, STL, slicer, printer or Git commit implementation.
- No modification of the older 2026-09-11 plan.
- No change to the Creality K2 profile, geometry model or delivery scope.

## Decisions

| # | Decision | Rationale |
| --- | --- | --- |
| 1 | Scalar parsing maps invalid Bounds6 values to job_invalid at the supplied JSON Pointer; canonicalJson rejects invalid values with FdmContractError code job_invalid at the first invalid value pointer. | Task 001 can assert public error behavior without inventing codes. |
| 2 | Task commit steps must run git diff --cached --name-only and stop unless the listed implementation files are the complete staged set. | A task commit must not capture pre-existing staged work. |
| 3 | beginArtifactStage(outputDirectory, kind, binding) alone creates a fresh mapped directory.next and returns an opaque StageHandleV1. publishArtifactStage(handle) accepts only that in-process handle and atomically renames its directory to the final mapped directory. | A newly created stage is distinguishable from a conflicting pre-existing directory without deleting either. |
| 4 | A candidate must never test connector_limit_exceeded and connector_missing in the same input. Multi-violation tests pair only simultaneously satisfiable predicates; rejection precedence remains unchanged. | Zero connectors and more than fourteen connectors cannot coexist. |
| 5 | No plan-specific hooks, custom executors or model overrides are required. The existing global review hooks remain active. | The repair changes only specification documents. |

## Architecture

~~~mermaid
flowchart LR
  A[Task 001: core semantics] --> B[Task 002: artifact-stage ownership]
  B --> C[Task 003: cut-plan test consistency]
  C --> R[2026-09-12 FDM contracts ready for Newton Plan]
~~~

## Verification strategy

- Re-lint 2026-09-12-blender-fdm-contracts after each sequential repair.
- Read the changed overview and task specification together; ensure every new
  public API, error code and test condition is named in both.
- The final check is the Newton plan linter plus a manual consistency review;
  no implementation tests run because no implementation is changed.

## Task dependency order

| # | Slug | Requires | Files touched |
| --- | --- | --- | --- |
| 001 | core-error-and-commit-repair | — | .newton/specs/2026-09-12-blender-fdm-contracts/000-overview.md, .newton/specs/2026-09-12-blender-fdm-contracts/001-core-job-and-k2-profile.md |
| 002 | artifact-stage-ownership-repair | 001 | .newton/specs/2026-09-12-blender-fdm-contracts/000-overview.md, .newton/specs/2026-09-12-blender-fdm-contracts/002-artifact-store-and-hash.md |
| 003 | cut-plan-test-repair | 002 | .newton/specs/2026-09-12-blender-fdm-contracts/004-cut-plan-contracts.md |

Each task edits only planning specifications. Run them in the listed order; no
two task files may be edited concurrently.
