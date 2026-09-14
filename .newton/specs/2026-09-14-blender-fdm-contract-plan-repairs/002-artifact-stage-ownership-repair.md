---
task: 2
slug: artifact-stage-ownership-repair
requires: [1]
status: pending
files:
  - .newton/specs/2026-09-12-blender-fdm-contracts/000-overview.md
  - .newton/specs/2026-09-12-blender-fdm-contracts/002-artifact-store-and-hash.md
---

# Task Second — Artifact Stage Ownership Repair

Read the corrective overview and the repaired task 001 first.

## Goal

Repair only the publication-stage ownership specification so a newly created
temporary directory is distinguishable from an external conflict. Do not change
TypeScript or test implementation files.

## Interfaces

The corrected overview replaces the ambiguous publishArtifactStage signature
with beginArtifactStage(outputDirectory, kind, binding): StageHandleV1 and
publishArtifactStage(handle): string. StageHandleV1 is opaque outside the
artifact module. Begin validates paths, rejects an already existing stage/final
as artifact_conflict, creates exactly the mapped directory.next and returns its
handle. Publish accepts only that process-created handle, verifies its stage
still exists and the final path is absent, atomically renames it, and returns
the final absolute directory. It never deletes any pre-existing path.

The repaired task 002 must test successful begin then publish separately from
pre-existing-stage and pre-existing-final conflicts. It must not combine an
accepted new stage with the condition that an external stage already exists.

## Steps

- [ ] Update only the 2026-09-12 overview with StageHandleV1 and the two-stage
  public API, including stable conflict pointer behavior.
- [ ] Update only task 002 with compatible interface, test and commit wording.
- [ ] Run the Newton plan linter for both plan directories; expect plan lint:
  OK for each.
- [ ] Read the two repaired documents together; expect no rule to require both
  a new stage and a pre-existing stage for one publication.
- [ ] Do not stage or commit files. This task repairs planning documents only.

## Acceptance criteria

- No implementation file changes.
- Publication ownership is deterministic without deleting a conflict.
