---
task: 4
slug: controlled-mesh-export
requires: [1, 2, 3]
status: pending
model: gpt-5.6-sol
effort: high
files:
  - plugins/blender/scripts/lib/export-payload.ts
  - plugins/blender/scripts/export-mesh.ts
  - plugins/blender/tests/export-payload.test.ts
  - plugins/blender/tests/export-mesh.test.ts
---

# Task Fourth — Controlled Mesh Export

Read `000-overview.md` first.

## Goal

Build and test the only permitted Blender geometry-export path: a static,
validated `execute_blender_code` payload that produces an atomically published
binary-STL mesh export without changing the selected source object or its
`.blend` file.

## Exact bindings

Use the task 001 `FdmJobV1`, `FdmJobArtifactRefV1`, `HexSha256` and
`FdmContractError` directly. Do not introduce aliases, relaxed variants or a
parallel export schema. The final success result and manifest use exactly this
`FdmMeshExportV1` shape:

```ts
{
  schemaVersion: 1,
  kind: "fdm-mesh-export",
  artifact: FdmJobArtifactRefV1,
  snapshotFingerprint: HexSha256,
  objectName: string,
  verticalAxis: "X" | "Y" | "Z",
  targetHeightMm: number,
  scaleToMillimeters: number,
  sourceBounds: Bounds6,
  physicalBoundsMm: Bounds6,
  triangleCount: number,
  geometryFingerprint: HexSha256,
  stl: { path: string, byteLength: number, sha256: HexSha256 },
  manifestPath: string
}
```

`Bounds6` is exactly `[minX, minY, minZ, maxX, maxY, maxZ]`. `artifact` is
exactly `FdmJobArtifactRefV1`, with `kind: "mesh-export"`, the canonical job
fingerprint and this export's geometry fingerprint copied into
`sourceGeometryFingerprint`. The manifest and CLI result use precisely these
field names, values, nesting and units. Do not emit, parse or test aliases
such as `bounds`, `worldBounds`, `stlSha256`, `meshFingerprint`, `outputPath`,
or a flattened STL record.

The fixed payload's tool request is exactly `{ code: string }`; its response
is exactly:

```ts
{
  schemaVersion: 1,
  kind: "fdm-mesh-export",
  objectName: string,
  geometryFingerprint: HexSha256,
  stagingDirectory: string,
  stagedStlPath: string,
  stagedManifestPath: string
}
```

Reject a missing, additional, renamed, malformed or mismatched field. This is
only the fixed export acknowledgement; it does not replace the independently
verified final `FdmMeshExportV1`.

Every CLI error is exactly this `FdmExportFailureV1`:

```ts
{
  schemaVersion: 1,
  stage: "preflight" | "bridge" | "export" | "verify" | "publish",
  code: FdmExportFailureCode
}
```

`FdmExportFailureCode` is exactly one of `"snapshot_invalid"`,
`"profile_mismatch"`, `"artifact_conflict"`, `"bridge_unavailable"`,
`"tool_missing"`, `"export_payload_invalid"`, `"export_result_invalid"`,
`"staging_invalid"` or `"export_verification_failed"`. It carries no raw
child-process output, profile value, arbitrary Blender response or filesystem
path. Keep this failure union separate from `FdmContractError`; do not add an
error message, cause, detail, path, stderr, result or alias field.

## Interfaces

| Direction | Exact contract | Use in this task |
| --- | --- | --- |
| Consumes task 001 | `FdmJobV1` and `FdmJobArtifactRefV1` | Accept only canonical job fields: the standard-K2 profile name, snapshot artifact path and source fingerprint, one unambiguous mesh object name, explicit finite `targetHeightMm`, `verticalAxis`, WSL-visible output directory, and named options. `jobFingerprint` is the canonical lower-case SHA-256 job value and is the only job-directory name. Reject unknown, stale, malformed, non-finite, or ambiguous input before a bridge call. |
| Consumes task 002 | `CrealityK2FdmProfileV1` | Require the immutable standard-K2 profile selected by `FdmJobV1`; retain its identity and 250 mm planner envelope in export evidence, and reject Plus or Pro names. |
| Consumes task 003 | `artifact-path.ts` validated WSL/Windows artifact-path contract | Resolve the output directory once. Under it, the only publication locations are `jobs/<jobFingerprint>/mesh.next/` followed by `jobs/<jobFingerprint>/mesh/`; use Blender-visible Windows paths only in the payload and WSL-visible paths for local checks. Final files are exactly `mesh-export.v1.stl` and `mesh-export.v1.json`. |
| Consumes the completed bridge foundation | `loadBridgeProfile`, `openMcpSession`, `McpSessionV1`, `requireTools`, `readToolPayload`, `captureSceneSnapshot`, `SceneSnapshotV1`, `fingerprintSnapshotSource`, and `DoctorReportV1` | Prove the configured bridge with doctor evidence, validate the declared and live snapshot and selected mesh, require only `execute_blender_code`, and parse its response without accepting arbitrary code. |
| Produces for tasks 005, 007, and 009 | `FdmMeshExportV1` | Write the JSON manifest beside the binary STL. It binds the source snapshot fingerprint, object identity, `verticalAxis`, canonical source and physical bounds, target height, scale, triangle count, canonical geometry SHA-256, complete STL byte length and SHA-256, and resolved final artifact paths. |
| Produces for tasks 005 and 007 | Fixed `execute_blender_code` mesh-export payload | The request is exactly `{ code: string }`, where `code` is the deterministic program from `export-payload.ts`. No caller may supply Python, code fragments, Blender operators, callbacks, alternate response fields, or unvalidated paths. |
| Consumes from `execute_blender_code` | Static result payload | Accept exactly `{ schemaVersion: 1, kind: "fdm-mesh-export", objectName: string, geometryFingerprint: HexSha256, stagingDirectory: string, stagedStlPath: string, stagedManifestPath: string }`. Reject missing, additional, renamed, or invalid fields and any value that does not name the expected staging directory and its two expected staged filenames. |
| Produces for task 009 | `export-mesh.ts` CLI | On success, print exactly one `FdmMeshExportV1`. On failure, print exactly one `FdmExportFailureV1` and publish neither a final STL nor a final manifest. |

## Canonical geometry fingerprint

Both the static Blender payload and the TypeScript STL parser implement the
same record serialization. For each emitted STL triangle, encode its three
vertices as nine IEEE-754 little-endian float32 values. Omit the STL normal.
Treat each vertex as its 12-byte group; rotate the three groups cyclically,
without reversing winding, to the lexicographically smallest 12-byte-first
36-byte record. Sort all 36-byte records lexicographically, prefix their
count as an unsigned little-endian 32-bit integer, and SHA-256 that byte
sequence. The lowercase result is `geometryFingerprint`: it is independent of
the STL header and is not a hash of text, JSON, vertex iteration order, normal
values or an arbitrary mesh serialization.

Hash the complete emitted STL byte stream independently, including the 80-byte
header, for `stl.sha256`, and store its full byte count in `stl.byteLength`.
The parser recomputes both hashes; it must not use the complete-file hash in
place of the geometry fingerprint, or vice versa.

## Publication invariant

For one `jobFingerprint`, the fixed Blender program creates only
`jobs/<jobFingerprint>/mesh.next/` and writes both staged files there as
`mesh-export.v1.stl` and `mesh-export.v1.json`. It verifies the pair before a
single directory rename of `mesh.next` to `mesh`. That rename is the only
publication operation: a reader sees both final files or neither one.

If `jobs/<jobFingerprint>/mesh/` already exists, fail with `artifact_conflict`
before requesting Blender work; never overwrite, merge into, delete, or rename
that final directory. Treat a pre-existing `mesh.next` as the same conflict so
an interrupted or concurrent job is not overwritten. A program may remove only
the `mesh.next` directory it created during its own failed attempt; it must not
remove an existing staging or final directory. Every post-reply check failure
must leave no `mesh/` directory created by this command. Do not invent another
directory name, a second publication path, or a per-file rename fallback.

## Steps

- [ ] Implement `plugins/blender/scripts/lib/export-payload.ts` as the sole
  builder for an `execute_blender_code` request. Its public input is only
  validated `FdmJobV1`-derived data and task 003 resolved paths: canonical mesh
  object identity, source snapshot fingerprint, target height, `verticalAxis`,
  profile identity, job fingerprint, and the resolved Blender-visible output
  directory. Return exactly `{ code: string }`; serialize all variable values
  as JSON data consumed by one fixed Python program. Do not accept a code
  string, callback, Blender operator, or path from the CLI.

- [ ] In that fixed program, obtain the named evaluated mesh through the
  dependency graph and transform every evaluated vertex by the object's
  `matrix_world`. Let `worldHeightOnVerticalAxis` be the selected world-axis
  maximum minus minimum, where `verticalAxis` maps only `X`, `Y`, or `Z` to
  that world coordinate. Reject a non-positive or non-finite height; otherwise
  set `scaleToMillimeters = targetHeightMm / worldHeightOnVerticalAxis` and
  apply that scalar to every world-coordinate vertex written to the STL.
  Build canonical world-coordinate triangle records and hash them for
  `geometryFingerprint`; this hash must be independent of any STL header.
  Hash the complete emitted STL byte stream separately for the STL byte hash.
  The source bounds and physical bounds are respectively world units and
  millimetres, and each is always `[minX, minY, minZ, maxX, maxY, maxZ]`.
  Leave source objects, collections, selection, names, and the open `.blend`
  unchanged.

- [ ] Have the same program write the staged binary STL and manifest only below
  `jobs/<jobFingerprint>/mesh.next/`. The manifest records the exact
  `FdmMeshExportV1` bindings from Interfaces, including independent geometry
  and complete-file-byte hashes, byte length, canonical bounds ordering and
  scale. Verify binary-STL record length, triangle count, geometry fingerprint
  and complete-file-byte hash before atomically renaming the whole staging
  directory to `jobs/<jobFingerprint>/mesh/`. Return exactly the static result
  payload above, using the expected staging paths. Do not create scene objects,
  duplicate the source, save a `.blend`, or publish individual files.

- [ ] Implement `plugins/blender/scripts/export-mesh.ts` to parse only
  `FdmJobV1`, require `CrealityK2FdmProfileV1`, and resolve output paths through
  task 003. Read the declared `SceneSnapshotV1`, recompute its source identity
  with `fingerprintSnapshotSource`, require equality with the job's source
  fingerprint, and reject any snapshot that does not identify exactly the
  requested mesh. Before opening the bridge, reject a final `mesh/` or staging
  `mesh.next/` conflict without deleting either directory.

- [ ] Make `export-mesh.ts` establish and prove the configured bridge before
  Blender work: call `loadBridgeProfile`, open `McpSessionV1` with
  `openMcpSession`, obtain and validate `DoctorReportV1`, capture and compare
  the live `SceneSnapshotV1`, and call `requireTools` for
  `execute_blender_code`. Submit precisely the builder result, `{ code: string
  }`, and use `readToolPayload` to validate precisely the static result schema
  in Interfaces. Do not add a generic execution mode or relax doctor, snapshot,
  fixed-payload, or source-mutation restrictions. Map every failure to the
  exact `FdmExportFailureV1` stage/code union and never add raw bridge,
  filesystem, profile or child-process detail.

- [ ] After Blender replies, independently read the final WSL-visible
  `jobs/<jobFingerprint>/mesh/mesh-export.v1.stl` and
  `jobs/<jobFingerprint>/mesh/mesh-export.v1.json`. Confirm both are regular
  files beneath the resolved output directory, the final directory and
  filenames are exact, binary-STL record length matches the manifest triangle
  count, and the complete STL SHA-256 and byte length match the manifest.
  Recompute canonical geometry records to verify the separate geometry hash;
  then verify every manifest binding against the canonical job, profile and
  snapshot. Reject a response whose staged values do not match the expected
  values even if the final files look valid. If a local verification failure
  follows this command's successful publication, remove only its just-created
  final `mesh/` directory so no final pair remains; never remove a conflicted
  pre-existing final or staging directory. Print one `FdmMeshExportV1` only
  after every check passes, with its exact bindings and no aliases.

- [ ] Add `plugins/blender/tests/export-payload.test.ts` with deterministic unit
  coverage. Assert byte-for-byte stable `{ code: string }` output for identical
  validated input and assert special mesh-name and Windows-path characters stay
  JSON data, never executable Python. Assert the static program evaluates the
  mesh, applies `matrix_world`, chooses `verticalAxis`, calculates
  `targetHeightMm / worldHeightOnVerticalAxis`, writes both canonical bounds in
  `[minX, minY, minZ, maxX, maxY, maxZ]` order, computes independent geometry
  and complete-file-byte hashes, and uses exactly `mesh.next` to `mesh` with
  the two versioned filenames and directory-rename publication. Assert it has
  no source mutation, scene-object creation, save, arbitrary-code input, or
  individual-file publication route. Assert every manifest field is the exact
  `FdmMeshExportV1` field and nested `stl` binding, with no alias field; its
  acknowledgement has only the exact static-result fields
  `schemaVersion`, `kind`, `objectName`, `geometryFingerprint`,
  `stagingDirectory`, `stagedStlPath` and `stagedManifestPath`.

- [ ] Add `plugins/blender/tests/export-mesh.test.ts` using the existing
  deterministic fake stdio MCP bridge. Cover successful ordering of doctor and
  snapshot validation, `requireTools`, the exact `{ code: string }` request,
  validation of the exact static result payload, and local final-pair
  verification. Assert the received request deep-equals the builder result,
  contains no caller-provided executable text, and yields a `FdmMeshExportV1`
  with the exact `artifact`, `sourceBounds`, `physicalBoundsMm`,
  `geometryFingerprint`, nested `stl` and `manifestPath` bindings. Verify
  fixtures distinguish cyclic float32 canonicalization, lexicographic ordering
  and the count prefix from the independent full-STL hash and header. No test
  fixture, helper or assertion may use an alias or substitute export shape.

- [ ] Extend `export-mesh.test.ts` with failure cases for a stale snapshot
  fingerprint, missing `execute_blender_code`, rejected or malformed/static
  payload with a missing, additional, renamed, or invalid field,
  selected-object mismatch, profile mismatch, output-path escape, invalid
  binary-STL record length, geometry-hash mismatch, STL-byte-hash or byte-length
  mismatch, and a bridge result that omits either staged artifact. Also cover an
  existing final `mesh/` and existing `mesh.next/` as `artifact_conflict`, and
  an interrupted or post-publication-invalid pair. For every failure, assert a
  result that exactly equals the allowed `FdmExportFailureV1` fields with one
  permitted stage and code, no prohibited detail fields, no final artifact pair
  from this command, and no execution request when validation or conflict
  detection should stop first.

- [ ] Run the focused export tests with:

  ```sh
  npm test -- plugins/blender/tests/export-payload.test.ts plugins/blender/tests/export-mesh.test.ts
  ```

  Expected outcome: both new test files pass, including exact bridge-contract,
  canonical-geometry, atomic-publication and rollback assertions.

- [ ] Run the repository checks with:

  ```sh
  npm run validate
  npm test
  ```

  Expected outcome: validation and the complete test suite pass with no changes
  outside this task's four files.

- [ ] Stage exactly the task files and create the task commit with:

  ```sh
  git add plugins/blender/scripts/lib/export-payload.ts
  git add plugins/blender/scripts/export-mesh.ts
  git add plugins/blender/tests/export-payload.test.ts
  git add plugins/blender/tests/export-mesh.test.ts
  git diff --cached --name-only
  git commit -m "feat(blender): add controlled mesh export"
  ```

  Expected outcome: the staged-file listing contains only the four paths in
  this task, and the commit contains the controlled export implementation and
  its tests.
