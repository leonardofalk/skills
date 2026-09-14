---
task: 1
slug: core-error-and-commit-repair
requires: []
status: pending
files:
  - .newton/specs/2026-09-12-blender-fdm-contracts/000-overview.md
  - .newton/specs/2026-09-12-blender-fdm-contracts/001-core-job-and-k2-profile.md
---

# Task First — Core Error and Commit Repair

Read the corrective overview and the 2026-09-12 Blender FDM overview first.

## Goal

Repair only the task-001 specification so its scalar error behavior and commit
scope are deterministic. Do not change TypeScript or test implementation files.

## Interfaces

The corrected 2026-09-12 overview must state that parseBounds6 rejects every
invalid shape, length, numeric, finite and ordering failure with FdmContractError
code job_invalid at the supplied JSON Pointer. It must state that canonicalJson
rejects a non-finite value with job_invalid at the first invalid value pointer.
FdmContractError exposes that pointer as readonly path.

The corrected task 001 must require an index check after staging: git diff
--cached --name-only must equal its four declared implementation/test files
before any commit command may run.

## Steps

- [ ] Update only the 2026-09-12 overview with the two scalar-parser error
  mappings and the exact pointer property.
- [ ] Update only task 001 with matching acceptance/rejection tests and the
  strict staged-index check.
- [ ] Run the Newton plan linter for both the corrective and 2026-09-12 plan
  directories; expect plan lint: OK for each.
- [ ] Read both changed documents together; expect every new rule to use the
  same error code, pointer name and staged-file condition.
- [ ] Do not stage or commit files. This task repairs planning documents only.

## Acceptance criteria

- No implementation file changes.
- Scalar error semantics and commit isolation are stated consistently in both
  repaired planning documents.
