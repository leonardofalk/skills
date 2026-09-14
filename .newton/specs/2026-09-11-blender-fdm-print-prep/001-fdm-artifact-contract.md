---
task: 1
slug: fdm-artifact-contract
requires: []
status: pending
model: gpt-5.6-terra
effort: medium
files:
  - plugins/blender/scripts/lib/fdm-contract.ts
  - plugins/blender/tests/fdm-contract.test.ts
---

# Task First — FDM Artifact Contract

Read `000-overview.md` first.

Define the strict FDM job and artifact-reference vocabulary consumed by all
later FDM commands. This module parses and canonicalizes job data and guards
artifact boundaries. It does not resolve host paths, inspect a snapshot,
access Blender, export geometry, or mutate a scene.

## Interfaces

### Produced

- `HexSha256`: exactly 64 lowercase hexadecimal characters.
- `FdmJobV1`: the immutable canonical job with exactly this shape:

  ```ts
  {
    schemaVersion: 1;
    profileName: "creality-k2";
    sourceSnapshot: { path: string; fingerprint: HexSha256 };
    objectName: string;
    targetHeightMm: number;
    verticalAxis: "X" | "Y" | "Z";
    outputDirectory: string;
  }
  ```

  `schemaVersion` is numeric `1`; no `version`, `jobId`, or any alias is part
  of the job. `sourceSnapshot.path` identifies a `scene-snapshot.v1.json`
  artifact and `sourceSnapshot.fingerprint` is the lower-case SHA-256 result
  supplied by `fingerprintSnapshotSource`. `outputDirectory` is WSL-visible;
  `targetHeightMm` is finite and positive. `verticalAxis` is exactly `X`, `Y`,
  or `Z`. The parser accepts a caller-selected valid axis; command-facing
  defaulting to `Z` belongs outside this parser, only when the user did not
  specify another orientation.
- `FdmJobInputV1`: the JSON-compatible untrusted input accepted by the parser.
- `fingerprintFdmJobV1(job: FdmJobV1): HexSha256`: calculate the lowercase
  SHA-256 of the canonical job representation excluding every derived value.
  This is the only job-directory name and the value embedded in artifact
  references, and it is the sole job input accepted by geometry, planning, and
  application commands. Do not put a fingerprint on `FdmJobV1`, accept a
  supplied job fingerprint, or hash a job reference containing its own
  fingerprint.
- `ArtifactKindV1`: exactly
  `"mesh-export" | "inspection" | "cut-plan" | "cut-result" | "delivery"`.
- `FdmJobArtifactRefV1`: exactly this immutable shape:

  ```ts
  {
    schemaVersion: 1;
    kind: ArtifactKindV1;
    jobFingerprint: HexSha256;
    sourceGeometryFingerprint: HexSha256;
    path: string;
  }
  ```

  `jobFingerprint` is produced only by `fingerprintFdmJobV1`. The
  `sourceGeometryFingerprint` is unavailable until mesh export, then copied
  unchanged by inspection, cut-plan, cut-result, and delivery references. A
  reference path is a string and is validated as part of the artifact contract.
- `FdmContractErrorCode`: the complete closed union
  `"job_invalid" | "artifact_ref_invalid" | "snapshot_invalid" |
  "fingerprint_invalid" | "profile_mismatch" | "path_invalid" |
  "artifact_conflict"`.
- `FdmContractError`: a stable `Error` subclass with readonly `name` equal to
  `"FdmContractError"`, readonly `code: FdmContractErrorCode`, and readonly
  `path: string` containing a JSON Pointer. Validation functions throw this
  type and do not leak arbitrary parsing exceptions. Messages are descriptive;
  consumers assert `name`, `code`, and `path`.
- `parseFdmJobV1(input: unknown): FdmJobV1`,
  `canonicalizeFdmJobV1(job: FdmJobV1): string`,
  `fingerprintFdmJobV1(job: FdmJobV1): HexSha256`,
  `parseFdmJobArtifactRefV1(input: unknown): FdmJobArtifactRefV1`, and a
  `createFdmJobArtifactRefV1(job: FdmJobV1, kind: ArtifactKindV1,
  sourceGeometryFingerprint: HexSha256, path: string): FdmJobArtifactRefV1`.
  The factory creates a validated reference from a canonical job, exported
  geometry fingerprint, artifact kind, and path with the exact shape above.

### Consumed

- A source snapshot is specifically `scene-snapshot.v1.json`; this task only
  validates its declared artifact path and SHA-256 representation. It does not
  read, hash, or certify that file. The mesh-export task validates the supplied
  `SceneSnapshotV1` and compares the `fingerprintSnapshotSource` result before
  its fixed payload runs.
- The K2 profile task consumes the canonical literal `"creality-k2"`.
- The artifact-path task owns host path conversion. This task rejects malformed
  or unvalidated paths according to the shared contract without implementing
  platform conversion.
- Mesh export creates the initial geometry fingerprint. Inspection, cut-plan,
  cut-result, and delivery artifacts must preserve it byte-for-byte and bind
  the same derived job fingerprint.

## Steps

- [ ] Add `plugins/blender/scripts/lib/fdm-contract.ts` with readonly exported
  types for `HexSha256`, `FdmJobV1`, `FdmJobInputV1`, `ArtifactKindV1`,
  `FdmJobArtifactRefV1`, `FdmContractErrorCode`, and `FdmContractError`.
  Use the exact job and reference field names and literal vocabulary in the
  overview. Clone accepted nested values so a later caller mutation cannot
  change a canonical parsed job or artifact reference. Expected outcome:
  later tasks import one authoritative contract without Blender execution.

- [ ] Implement a strict JSON-object parser for `FdmJobV1`. Reject non-object
  values, arrays, nonstandard prototypes, prototype-derived values, missing
  keys, and unknown keys. Require exactly `schemaVersion`, `profileName`,
  `sourceSnapshot`, `objectName`, `targetHeightMm`, `verticalAxis`, and
  `outputDirectory`; require exactly `path` and `fingerprint` inside
  `sourceSnapshot`. Validate numeric schema version `1`, literal
  `"creality-k2"`, a non-empty mesh object name, a finite positive height, and
  one of the three uppercase axis literals. Reject empty-after-trim text, NUL
  characters, relative paths, Windows drive/backslash paths, and `.` or `..`
  path segments where the contract requires an artifact or output path.
  Require snapshot paths to name `scene-snapshot.v1.json`. Expected outcome:
  downstream geometry commands receive unambiguous, closed-shape job data.

- [ ] Implement canonicalization in the fixed job order `schemaVersion`,
  `profileName`, `sourceSnapshot` (`path`, then `fingerprint`), `objectName`,
  `targetHeightMm`, `verticalAxis`, and `outputDirectory`. Use JSON numeric
  serialization without locale-dependent output. `fingerprintFdmJobV1` must
  hash only this canonical job JSON, producing a 64-character lower-case
  SHA-256 value. Expected outcome: semantically identical jobs yield identical
  canonical JSON and job fingerprints; neither a job nor its canonical JSON
  contains a self-referential derived fingerprint.

- [ ] Implement strict artifact-reference parsing and the creation factory.
  Accept only numeric `schemaVersion: 1`, the five exact `ArtifactKindV1`
  values (including `"cut-result"`), a derived valid job fingerprint, a valid
  source geometry fingerprint, and a validated non-empty `path`. The factory
  must derive `jobFingerprint` through `fingerprintFdmJobV1(job)`, never accept
  an alias or caller-provided job-id/string value. It may be used only after a
  mesh export supplies `sourceGeometryFingerprint`; it must not manufacture or
  change that geometry value. Expected outcome: later manifests use one exact
  cross-artifact lineage shape.

- [ ] Map every validation failure to `FdmContractError` using exactly one of
  the overview codes. Use standard JSON Pointer paths, such as `/targetHeightMm`
  and `/kind`: the root is `""`; escape `~` as `~0` and `/` as `~1`; unknown
  keys point to their encoded member. Use `job_invalid` for job shape and
  scalar validation, `snapshot_invalid` for snapshot artifact shape/name,
  `fingerprint_invalid` for both SHA-256 representations, `profile_mismatch`
  for a profile other than `creality-k2`, `path_invalid` for malformed job or
  artifact paths, and `artifact_ref_invalid` for reference shape or kind.
  Reserve `artifact_conflict` for a validated artifact that conflicts with an
  already-established contract boundary. Expected outcome: callers receive
  deterministic structured failures with JSON Pointer locations.

- [ ] Add `plugins/blender/tests/fdm-contract.test.ts`. Cover successful parse,
  deep isolation from mutation, canonical JSON stability, and the known
  SHA-256 job fingerprint for a valid fixture. Assert exact artifact-reference
  results for every kind: `mesh-export`, `inspection`, `cut-plan`,
  `cut-result`, and `delivery`, including `schemaVersion`, `jobFingerprint`,
  unchanged `sourceGeometryFingerprint`, and `path`.

- [ ] Add rejection tests asserting `instanceof FdmContractError`, `name`,
  exact code, and exact JSON Pointer `path` for: non-object job input; missing
  and unknown job keys (including `/bad~1key`); an invalid profile; malformed
  snapshot object/name; blank object name; invalid, prefixed, uppercase, or
  wrong-length fingerprints; invalid axes; relative, Windows, parent-segment,
  and NUL paths; and `NaN`, infinity, zero, and negative height. Add matching
  reference cases for invalid schema version, unknown kind, malformed job or
  geometry fingerprint, missing path, and unknown keys. Verify `cut-result` is
  accepted and that a changing geometry fingerprint is not silently replaced.
  Expected outcome: malformed JSON cannot bypass the common artifact contract.

- [ ] Run `npm run validate && npm test`. Expected outcome: repository
  validation and the full suite pass, including the new contract tests.

- [ ] Commit only the listed task files with `git add --
  plugins/blender/scripts/lib/fdm-contract.ts
  plugins/blender/tests/fdm-contract.test.ts`, verify
  `git diff --cached --name-only` lists exactly those two paths, then run
  `git commit -m "feat(blender): define FDM artifact contract"`. Expected
  outcome: one focused commit contains the contract implementation and its
  tests with no unrelated staged changes.
