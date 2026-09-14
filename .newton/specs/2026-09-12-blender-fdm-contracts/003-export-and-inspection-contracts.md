---
task: 3
slug: export-and-inspection-contracts
requires: [1, 2]
status: pending
model: gpt-6-astra
effort: high
files:
  - plugins/blender/scripts/lib/fdm-export.ts
  - plugins/blender/scripts/lib/fdm-inspection.ts
  - plugins/blender/tests/fdm-export.test.ts
  - plugins/blender/tests/fdm-inspection.test.ts
---

# Task Third — Export and Inspection Contracts

Read `000-overview.md` first.

## Objective

Implement the immutable export and inspection contracts that connect the job
and artifact primitives from tasks 001 and 002. They only validate and relate
evidence. They do not call Blender, write STL files, inspect a slicer, mutate a
model, or apply a scale conversion.

## Contracts

Use the task-001 scalar parsers, `FdmContractError`, deep clone/freeze rules,
and task-002 artifact and binary-STL hash helpers. Do not duplicate canonical
JSON, path, binary-STL, or SHA-256 algorithms. Every successful parser returns
a deeply cloned, recursively frozen value and rejects unknown keys at every
object level with an overview-allowed error code and RFC 6901 pointer.

```ts
interface FdmMeshExportV1 {
  readonly schemaVersion: 1;
  readonly kind: "fdm-mesh-export";
  readonly artifact: FdmJobArtifactRefV1;
  readonly snapshotFingerprint: HexSha256;
  readonly objectName: string;
  readonly verticalAxis: AxisV1;
  readonly targetHeightMm: number;
  readonly scaleToMillimeters: number;
  readonly sourceBounds: Bounds6;
  readonly physicalBoundsMm: Bounds6;
  readonly triangleCount: number;
  readonly geometryFingerprint: HexSha256;
  readonly stl: {
    readonly path: string;
    readonly byteLength: number;
    readonly sha256: HexSha256;
  };
  readonly manifestPath: string;
}

interface FdmInspectionV1 {
  readonly schemaVersion: 1;
  readonly kind: "fdm-inspection";
  readonly artifact: FdmJobArtifactRefV1;
  readonly meshExport: FdmJobArtifactRefV1;
  readonly geometryFingerprint: HexSha256;
  readonly physicalBoundsMm: Bounds6;
  readonly triangleCount: number;
  readonly components: number;
  readonly boundaryEdgeCount: number;
  readonly nonManifoldEdgeCount: number;
  readonly degenerateTriangleCount: number;
  readonly windingConsistent: boolean;
  readonly envelopeMm: [250, 250, 250];
  readonly fitsEnvelope: boolean;
  readonly artifactPath: string;
}

type StlTriangleV1 = {
  readonly vertices: readonly [
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ];
};

interface InspectionEvidenceV1 {
  readonly export: FdmMeshExportV1;
  readonly artifact: FdmJobArtifactRefV1;
  readonly stlBytes: Uint8Array;
  readonly triangles: readonly StlTriangleV1[];
  readonly physicalBoundsMm: Bounds6;
  readonly components: number;
  readonly boundaryEdgeCount: number;
  readonly nonManifoldEdgeCount: number;
  readonly degenerateTriangleCount: number;
  readonly windingConsistent: boolean;
}
```

The public API is exactly:

```ts
parseFdmMeshExportV1(value, binding): FdmMeshExportV1
createFdmInspectionV1(evidence): FdmInspectionV1
parseFdmInspectionV1(value, binding): FdmInspectionV1
```

For both parsers, `binding` is exactly
`{ jobFingerprint: HexSha256, sourceGeometryFingerprint: HexSha256 }`.
`parseFdmMeshExportV1` requires a `mesh-export` artifact whose job and source
geometry fingerprints equal the binding. It also requires
`geometryFingerprint === binding.sourceGeometryFingerprint`.

`parseFdmInspectionV1` requires an `inspection` artifact and a `mesh-export`
`meshExport` reference. Both references must equal the binding and therefore
each other on job and source geometry fingerprints. It additionally requires
`geometryFingerprint === binding.sourceGeometryFingerprint`; reference lineage
alone is insufficient. It must derive the expected fit from the extents of
`physicalBoundsMm` and fixed `envelopeMm`, then require
`fitsEnvelope === expectedFit`. `fitsEnvelope` is never an independently
chosen boolean.

`schemaVersion` and `kind` have the literals shown above. Bounds use `Bounds6`;
all fingerprints use `HexSha256`; `verticalAxis` uses `AxisV1`;
`targetHeightMm` and `scaleToMillimeters` are finite and greater than zero;
all counts and `stl.byteLength` are non-negative integers; and topology counts
follow the same count rule. `windingConsistent` is boolean and `envelopeMm` is
exactly `[250, 250, 250]`.

`FdmJobV1.outputDirectory` is the only absolute output path and is never stored
in an export or inspection. Artifact references use the task-002 exact mapping.
`manifestPath` is exactly
`jobs/<jobFingerprint>/mesh/mesh-export.v1.json`; `artifactPath` is exactly
`jobs/<jobFingerprint>/inspection/fdm-inspection.v1.json`; and the exported
STL path is exactly `jobs/<jobFingerprint>/mesh/mesh-export.v1.stl`. All three
are validated mapped relative paths, never absolute WSL paths. A parser must
reject any other safe-looking STL path. Resolve a relative artifact path only
through task-002 `resolveArtifactPath(outputDirectory, reference)`.

`createFdmInspectionV1` is the sole evidence-to-inspection constructor. It
parses `evidence.export` using the binding established by its `mesh-export`
artifact, requires an `inspection` evidence artifact with the same binding,
and emits the parsed export artifact, export geometry fingerprint, and mapped
inspection artifact path. The emitted `fitsEnvelope` is derived, never copied
from evidence.

Before emitting, creation verifies:

- `stlBytes.byteLength` and task-002 `stlByteSha256` equal the export
  `stl.byteLength` and `stl.sha256`, including every header and normal byte.
- Task-002 canonical binary-STL geometry hashing of the physical triangles
  equals the export geometry fingerprint. Every supplied triangle contains
  finite physical-scale vertex triples; changing a vertex cannot pass because
  bytes or a declared fingerprint remain unchanged.
- `triangles.length` equals export `triangleCount`, and exact bounds derived
  from those physical triangles equal both `evidence.physicalBoundsMm` and
  `export.physicalBoundsMm`.
- Evidence provides the topology counts and winding flag. The result uses
  `[250, 250, 250]` and computes its envelope-fit value from physical extents.

The geometry is already millimetres. Creation must never reapply
`verticalAxis`, `sourceBounds`, `targetHeightMm`, or `scaleToMillimeters` when
deriving hashes, counts, or bounds.

## Work

- [ ] Add failing `fdm-export.test.ts` cases for a complete parsed export with
  an explicit matching binding and its exact mapped STL path. Cover wrong
  schema or kind; unknown top-level and nested `stl` keys; invalid axis,
  bounds, fingerprints, numeric values, counts, and byte length; wrong
  artifact kind; job, artifact-source, or geometry/binding lineage mismatch;
  absolute or escaping paths; wrong manifest path; every non-mapped STL path;
  and deep clone/freeze behavior.
- [ ] Add failing `fdm-inspection.test.ts` parser cases for a complete parsed
  inspection with a matching binding. Cover wrong schema or kind; unknown
  keys; malformed artifact or mesh-export reference; wrong reference kinds;
  mismatched job or source-geometry lineage; an inspection
  `geometryFingerprint` that differs from `binding.sourceGeometryFingerprint`;
  invalid bounds, counts, or boolean values; non-fixed envelope; a
  `fitsEnvelope` value inconsistent with bounds; bad inspection artifact path;
  and deep clone/freeze behavior.
- [ ] Build one valid in-memory `InspectionEvidenceV1` fixture: valid binary
  STL bytes, matching physical `StlTriangleV1` vertices, a parsed mesh export
  with the mapped STL path, and an inspection artifact under one binding.
  Assert creation produces exact references, geometry fingerprint, physical
  bounds, triangle count, fixed envelope, and derived fit. Assert the
  inspection parser accepts it only with the same binding.
- [ ] Add independent evidence failures for changed vertex data; a changed STL
  byte, including header and normal bytes; altered byte hash or length; altered
  canonical geometry/source fingerprint; changed inspection job fingerprint;
  changed physical bounds; changed triangle count; and artifact or export
  references that fail binding. Assert established error conventions.
- [ ] Add an evidence case whose source bounds, vertical axis, target height,
  and scale would change results if applied twice. Creation accepts the original
  physical triangles and bounds, rejects changed physical evidence, and never
  rescales.
- [ ] Add envelope boundary cases: fit is true exactly when every physical
  extent is at most its corresponding fixed envelope value. Tampering with a
  parsed `fitsEnvelope` must fail even when references and fingerprints match.
- [ ] Run the new suites first and confirm their failures are limited to absent
  export and inspection contract behavior.
- [ ] Implement `fdm-export.ts` with only `parseFdmMeshExportV1`: strict
  parsing, clone/freeze, exact artifact binding, geometry-binding invariant,
  and mapped relative manifest and STL paths.
- [ ] Implement `fdm-inspection.ts` with only `createFdmInspectionV1` and
  `parseFdmInspectionV1`: strict parsing, clone/freeze, full-byte and canonical
  geometry evidence, exact physical bounds and triangle count, all artifact
  bindings, geometry-binding invariant, and derived fit invariant.
- [ ] Keep cross-contract fixtures in the two declared test files and
  temporary test directories only. Do not add persistent fixtures or modify
  files outside this task's four paths.

## Verification

- [ ] Run `node --test plugins/blender/tests/fdm-export.test.ts plugins/blender/tests/fdm-inspection.test.ts`; both targeted suites pass.
- [ ] Run `node scripts/validate-marketplaces.ts`; it exits successfully.
- [ ] Run `node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/*/tests/*.test.ts`; all suites pass.
- [ ] Confirm no `before_plan` output applies. Run configured global review
  hooks and resolve their findings before committing.

## Commit

- [ ] Stage exactly these files:

  ```text
  plugins/blender/scripts/lib/fdm-export.ts
  plugins/blender/scripts/lib/fdm-inspection.ts
  plugins/blender/tests/fdm-export.test.ts
  plugins/blender/tests/fdm-inspection.test.ts
  ```

- [ ] Verify `git diff --cached --name-only` lists exactly those four paths,
  then commit them with:

  ```text
  feat(blender): add export and inspection contracts
  ```
