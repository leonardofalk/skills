---
task: 3
slug: cut-plan-test-repair
requires: [2]
status: blocked
files:
  - .newton/specs/2026-09-12-blender-fdm-contracts/004-cut-plan-contracts.md
---

# Task Third — Cut Plan Test Repair

Read the corrective overview and repaired task 002 first.

## Goal

Repair only the impossible multi-violation test in the cut-plan specification.
Do not change TypeScript or test implementation files.

## Interfaces

The rejection order remains topology_unsuitable, plane_limit_exceeded,
part_limit_exceeded, connector_limit_exceeded, part_count_invalid,
envelope_exceeded, connector_missing, connector_clearance_nonpositive.

A connector-limit test contains more than fourteen connectors and therefore
expects connector_limit_exceeded. A connector-missing test contains zero
connectors and therefore expects connector_missing. These are separate test
fixtures; no fixture attempts to satisfy both predicates.

## Steps

- [ ] Update only task 004 to replace the contradictory compound test with the
  two independent, satisfiable cases.
- [ ] Confirm every remaining multi-violation fixture contains predicates that
  can hold simultaneously and asserts the documented first applicable
  rejection.
- [ ] Run the Newton plan linter for both plan directories; expect plan lint:
  OK for each.
- [ ] Do not stage or commit files. This task repairs planning documents only.

## Acceptance criteria

- No implementation file changes.
- No task specification asks one candidate to have both zero and more than
  fourteen connectors.
