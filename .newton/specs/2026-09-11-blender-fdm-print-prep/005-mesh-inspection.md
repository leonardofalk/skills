---
task: 5
slug: mesh-inspection
requires: [1, 4]
status: pending
model: gpt-5.6-sol
effort: high
files:
  - plugins/blender/scripts/lib/binary-stl.ts
  - plugins/blender/scripts/lib/mesh-analysis.ts
  - plugins/blender/scripts/inspect-mesh.ts
  - plugins/blender/tests/binary-stl.test.ts
  - plugins/blender/tests/mesh-analysis.test.ts
  - plugins/blender/tests/inspect-mesh.test.ts
---

# Task Fifth — Mesh Inspection

Read `000-overview.md` first.

Build the deterministic, read-only inspection boundary between the controlled
mesh export and cut planning. It verifies that the physical-scale STL published
by task 004 still has the exact bytes and geometry that its manifest declares,
then reports mesh diagnostics and conservative K2-envelope fit. It never
repairs, reorders, welds, rescales, cuts, scores, or otherwise changes mesh
geometry. Candidate generation, layout, and scoring belong exclusively to task
006.

## Interfaces

### Consumes

- Task 001's canonical `FdmJobV1` and `FdmJobArtifactRefV1`. Accept no loose
  job format. Resolve the job directory only through the validated artifact-path
  contract and require the immutable `"creality-k2"` profile.
- Task 004's `FdmMeshExportV1` JSON manifest and its `mesh-export.v1.stl`.
  The STL is already in physical millimetres: its vertices, bounds, triangle
  count, and `targetHeightMm` were set by the controlled export payload.
- `CrealityK2FdmProfileV1`'s `[250, 250, 250]` mm planner envelope. The
  hardware's 260 mm cube is never an inspection-fit threshold.

### Produces

- Exactly one atomically published `fdm-inspection.v1.json` at the resolved
  inspection artifact path. Task 006 consumes that completed artifact only.
  Do not publish a candidate, score, cut plane, layout, SVG, or cut-plan.
- The JSON is exactly this `FdmInspectionV1` shape, with no additional fields:

  ```ts
  {
    schemaVersion: 1;
    kind: "fdm-inspection";
    artifact: FdmJobArtifactRefV1;
    meshExport: FdmJobArtifactRefV1;
    geometryFingerprint: HexSha256;
    physicalBoundsMm: Bounds6;
    triangleCount: number;
    components: number;
    boundaryEdgeCount: number;
    nonManifoldEdgeCount: number;
    degenerateTriangleCount: number;
    envelopeMm: [number, number, number];
    fitsEnvelope: boolean;
    artifactPath: string;
  }
  ```

  `artifact.kind` is exactly `"inspection"`; `meshExport.kind` is exactly
  `"mesh-export"`; each is a complete `FdmJobArtifactRefV1`; their job and
  source-geometry fingerprints must be equal; `geometryFingerprint` must equal
  that bound source-geometry fingerprint. `physicalBoundsMm` is the parsed STL
  bounds in `[minX, minY, minZ, maxX, maxY, maxZ]` order. `envelopeMm` is
  exactly `[250, 250, 250]`; `fitsEnvelope` is true only when every physical
  dimension fits it.

- Stable `FdmContractError` failures with an allowed code and JSON Pointer are
  emitted through task 001's error boundary for malformed or non-finite STL,
  missing or conflicting artifacts, hash or manifest disagreement, stale job
  identity, and invalid paths. A failed command writes no inspection artifact
  and leaves no staging directory behind.

The inspection artifact intentionally contains neither the STL byte hash,
source bounds, vertical axis, nor scale. Those are validated export-manifest
evidence, not inspection fields. The full-byte hash is still recomputed and
checked before publication.

## Steps

- [ ] Define narrow TypeScript input types for task 001's `FdmJobV1` and task
  004's exact `FdmMeshExportV1` fields; use their validators rather than
  duplicating or broadening either contract. Require the export artifact
  reference, snapshot fingerprint, object name, vertical axis, target height,
  scale, source bounds, physical bounds, triangle count, geometry fingerprint,
  and `{ path, byteLength, sha256 }` STL evidence before inspection.

- [ ] Implement `plugins/blender/scripts/lib/binary-stl.ts` as a strict binary
  STL decoder. Require an 80-byte header, a little-endian uint32 triangle
  count, and exactly `84 + triangleCount * 50` bytes with overflow-safe length
  arithmetic. Decode each normal and vertex as a finite little-endian float32;
  retain the three emitted vertices and attribute word. Reject text STL,
  truncated data, surplus data, impossible counts, and non-finite values.

- [ ] Implement the exact canonical geometry fingerprint required by
  `FdmMeshExportV1` in that library and use it for parsed STL data:

  1. Represent every triangle by its nine IEEE-754 little-endian float32 vertex
     values: a 36-byte record. Exclude the normal and attribute word.
  2. Cyclically rotate the three 12-byte vertex groups, never reverse winding,
     and retain the rotation ordered lexicographically by first 12-byte group,
     then second, then third (the lexicographically smallest 12-byte-first
     representation).
  3. Sort all retained 36-byte records lexicographically.
  4. Prefix the sorted sequence with its unsigned little-endian uint32 record
     count and SHA-256 the resulting bytes.

  Export a separate SHA-256 of the complete original STL byte stream, including
  its 80-byte header. Never substitute one hash for the other.

- [ ] Add `plugins/blender/tests/binary-stl.test.ts` fixtures that prove exact
  decoding and the count-prefix/cyclic-rotation hash against independently
  constructed expected bytes. Cover all cyclic rotations of one triangle,
  winding reversal remaining distinct, triangle-record sort order, count-prefix
  changes, header-only mutation, truncated header or record, surplus bytes,
  impossible count, and non-finite floats. Header-only changes must preserve
  geometry fingerprint while changing the complete-byte SHA-256.

- [ ] Implement `plugins/blender/scripts/lib/mesh-analysis.ts` over parsed,
  physical-millimetre triangles. Derive `Bounds6`, edge-connected component
  count, boundary-edge count (incidence 1), non-manifold-edge count (incidence
  greater than 2), and degenerate-triangle count (repeated vertices or zero
  area), without modifying any triangle. Use bitwise float vertex keys,
  undirected sorted edge keys, and sorted traversal so all diagnostic results
  are deterministic. Incidence-two edges are manifold interior edges and are
  not reported by `FdmInspectionV1`.

- [ ] Evaluate the physical dimensions from the parsed `physicalBoundsMm`
  directly against `[250, 250, 250]`, yielding only `fitsEnvelope` for the
  exact inspection contract. Do not derive a scale from source bounds, assume
  Blender `Z`, use `targetHeightMm / sourceHeight`, or multiply vertices again.
  The export manifest's source bounds, selected vertical axis, target height,
  and `scaleToMillimeters` are validation evidence only: verify their finite
  values and verify that its physical bounds and triangle count equal the
  parsed STL evidence.

- [ ] Add `plugins/blender/tests/mesh-analysis.test.ts` fixtures for a closed
  in-envelope solid, an oversized physical solid, an open mesh, a
  non-manifold edge, separate edge-connected components, and repeated-vertex
  and zero-area degenerates. Assert exact counts, physical bounds, conservative
  envelope verdict, and stable results under input-triangle ordering changes.
  Include a proof that inspection performs no source-axis or Z-specific
  scaling.

- [ ] Implement `plugins/blender/scripts/inspect-mesh.ts` as a deterministic
  CLI accepting exactly `--job <FdmJobV1-json>`. Resolve the controlled export
  from that job, validate its manifest and paired `FdmJobArtifactRefV1`, then
  parse the binary STL. Recompute and compare both the complete-file SHA-256
  and the exact canonical geometry fingerprint. Also compare byte length,
  triangle count, parsed physical bounds, snapshot fingerprint, object name,
  profile, target height, and vertical axis to their validated job/export-
  manifest counterparts. Validate source bounds and finite scale only as
  export-manifest evidence; do not use them to recalculate STL coordinates.
  Reject any mismatch before diagnostics or publication.

- [ ] Once all checks pass, construct the exact `FdmInspectionV1`: create the
  inspection `FdmJobArtifactRefV1` from the canonical job fingerprint, the
  unchanged export source-geometry fingerprint, and resolved inspection path;
  copy the complete mesh-export reference after validating it; bind
  `geometryFingerprint`; add only the parsed bounds and count, analysis counts,
  envelope, fit verdict, and `artifactPath`. Serialize deterministically into a
  sibling staging directory and atomically rename it into place. A pre-existing
  final inspection artifact is `artifact_conflict`; never overwrite or delete
  it.

- [ ] In `plugins/blender/tests/inspect-mesh.test.ts`, create controlled job,
  manifest, and binary-STL fixtures in each temporary workspace. Prove this
  command succeeds, exits `0`, writes only the resolved inspection artifact,
  and emits one compact JSON object containing the canonical job fingerprint,
  bound source geometry fingerprint, and artifact path:

  ```bash
  node plugins/blender/scripts/inspect-mesh.ts --job "$PWD/plugins/blender/tests/fixtures/inspect-mesh/valid-job.v1.json"
  ```

  Prove it rejects a header-only byte mutation because the complete-file hash
  differs even though the canonical geometry fingerprint is unchanged; prove a
  changed vertex fails the canonical fingerprint check. Also cover bad byte
  length, changed manifest bounds/count/byte hash/geometry hash, mismatched
  export-reference kind or fingerprints, changed job snapshot or object,
  invalid profile or path, malformed/non-finite data, pre-existing artifact,
  and a non-finite export-scale/source-bound manifest. Every rejection leaves
  no `fdm-inspection.v1.json`, emits no stdout result, and supplies a stable
  `FdmContractError` code and pointer on stderr. Do not add fixture files
  outside this task's six listed files.

- [ ] Run the concrete checks:

  ```bash
  node --test plugins/blender/tests/binary-stl.test.ts
  node --test plugins/blender/tests/mesh-analysis.test.ts
  node --test plugins/blender/tests/inspect-mesh.test.ts
  npm run validate
  npm test
  ```

- [ ] Stage exactly these six files:

  ```bash
  git add plugins/blender/scripts/lib/binary-stl.ts plugins/blender/scripts/lib/mesh-analysis.ts plugins/blender/scripts/inspect-mesh.ts plugins/blender/tests/binary-stl.test.ts plugins/blender/tests/mesh-analysis.test.ts plugins/blender/tests/inspect-mesh.test.ts
  ```

- [ ] Commit the staged task with this exact command; the commit must contain
  only the six files in this task's frontmatter:

  ```bash
  git commit -m "feat(blender): inspect exported FDM meshes"
  ```
