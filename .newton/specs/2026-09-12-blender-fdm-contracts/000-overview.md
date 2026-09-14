---
plan: blender-fdm-contracts
created: 2026-09-12
status: approved
tasks: 6
prerequisites:
  - 2026-09-08-blender-mcp-foundation
---

# Blender Plugin — FDM Contract Foundation

## Goal

Create the deterministic data contracts required before plugins/blender can prepare a Blender mesh for FDM printing on the standard Creality K2. The plan delivers validated TypeScript models, canonical hashing, artifact-publication rules and shared fixture builders. It does not export, inspect, cut, mutate or deliver a real Blender model.

This plan supersedes the unready 2026-09-11-blender-fdm-print-prep as the contract source of truth. That earlier directory remains untouched for review. A later workflow plan will consume these contracts to build the controlled export, inspection, cut-planning, application and delivery CLIs.

## Non-goals

- No MCP calls, Blender changes, STL writes, 3MF, G-code, slicer control or printer communication.
- No generic arbitrary Python execution path.
- No K2 Plus, K2 Pro or custom-printer profile in v1.
- No direct modification of the prior FDM plan or its task files.

## Delegated decisions

The user delegated technical choices and automatic overview approval. The standard Creality K2 profile is fixed for v1: FFF, 260 × 260 × 260 mm physical volume, 0.4 mm nozzle, 1.75 mm filament, PLA beginner default and a conservative 250 × 250 × 250 mm planner envelope. The 5 mm margin is plugin policy, not a claim about the machine's hard limit.

Every future job requires explicit target height. The current diorama example is 400 mm, but another model never inherits it automatically. The model may explain review artifacts; validation, hashing, scores, paths and mutation preconditions stay deterministic. Existing global review hooks apply; there are no plan-specific hooks, custom executors or other overrides.

## Exact contracts

### Scalar values and errors

HexSha256 matches exactly /^[0-9a-f]{64}$/. AxisV1 is X, Y or Z. Bounds6 is exactly [minX, minY, minZ, maxX, maxY, maxZ], all finite, with each minimum no greater than its paired maximum.

parseBounds6 rejects every invalid shape, length, numeric, finite and ordering value with FdmContractError code job_invalid at the supplied JSON Pointer. canonicalJson sorts object keys lexicographically, preserves array order and rejects a non-finite value with FdmContractError code job_invalid at the first invalid value pointer. FdmContractError has exactly name FdmContractError, one code from job_invalid, artifact_ref_invalid, snapshot_invalid, fingerprint_invalid, profile_mismatch, path_invalid or artifact_conflict, and an RFC 6901 JSON Pointer path beginning with / or the empty root string.

### Printer and job

CrealityK2FdmProfileV1 has exactly schemaVersion 1, name creality-k2, physicalVolumeMm [260,260,260], plannerEnvelopeMm [250,250,250], nozzleDiameterMm 0.4, filamentDiameterMm 1.75 and defaultMaterial PLA.

FdmJobV1 has exactly schemaVersion 1, profileName creality-k2, sourceSnapshot { path, fingerprint }, objectName, targetHeightMm, verticalAxis and outputDirectory. targetHeightMm is finite and greater than zero. verticalAxis is AxisV1. outputDirectory must match exactly `/mnt/[a-z]/<one-or-more-safe-segments>`: lowercase drive letter, slash-separated non-empty segments, no dot segment, backslash, NUL or newline. This is v1's Windows/WSL shared-volume boundary.

The public core API is exactly `parseHexSha256(value, path): HexSha256`, `parseBounds6(value, path): Bounds6`, `canonicalJson(value): string`, `parseFdmJobV1(value): FdmJobV1`, `fingerprintFdmJobV1(job): HexSha256` and `CREALITY_K2_FDM_PROFILE_V1: CrealityK2FdmProfileV1`. The fingerprint function SHA-256 hashes canonical FdmJobV1 and is derived, never an input. FdmJobV1 validates a snapshot fingerprint only as HexSha256; the later workflow validates it with the foundation fingerprintSnapshotSource function. FdmContractError exposes its JSON Pointer as readonly `path: string`.
Every successful parse or create API in this overview returns a deep clone recursively frozen through every nested array and object; no returned contract value aliases caller input.

sourceSnapshot.path is an absolute POSIX path ending exactly in `/scene-snapshot.v1.json`, with no backslash, NUL, CR, LF, empty segment, dot segment or parent segment. objectName is a string whose trimmed value is non-empty and contains no NUL, CR or LF; whitespace inside a Blender name is valid. A fixed canonical JSON vector is `canonicalJson({ b: [true, 'x'], a: 1 }) === '{"a":1,"b":[true,"x"]}'`; its SHA-256 is `63e8063d9dc6f0fd5a24b4706818a165fd57c3531b74466cf5dea62bff09b0b6`.

### Artifact and hash

ArtifactKindV1 is exactly mesh-export, inspection, cut-plan, cut-result or delivery. FdmJobArtifactRefV1 has exactly schemaVersion 1, kind, jobFingerprint, sourceGeometryFingerprint and path. The job fingerprint comes from fingerprintFdmJobV1. The source geometry fingerprint begins at mesh export and is copied unchanged afterward. Reference path is outputDirectory-relative, not absolute, and matches exactly `jobs/<jobFingerprint>/<directory>/<file>` with safe slash-separated segments only.

The exact mapping is mesh-export to `mesh/mesh-export.v1.json`, inspection to `inspection/fdm-inspection.v1.json`, cut-plan to `plan/fdm-cut-plan.v1.json`, cut-result to `cut/cut-result.v1.json`, and delivery to `delivery/fdm-delivery.v1.json`. The public artifact API is exactly `artifactLocation(kind, jobFingerprint): { directory: string, manifest: string }`, `createFdmJobArtifactRefV1(kind, binding): FdmJobArtifactRefV1`, `parseFdmJobArtifactRefV1(value, binding): FdmJobArtifactRefV1` and `resolveArtifactPath(outputDirectory, reference): string`, where binding is exactly `{ jobFingerprint: HexSha256, sourceGeometryFingerprint: HexSha256 }`. Create and parse reject unequal bindings. A malformed ref is artifact_ref_invalid; malformed fingerprint is fingerprint_invalid; malformed relative or resolved path is path_invalid; a conflicting stage/final location is artifact_conflict. Error paths use the core JSON Pointer rules.
For an unequal artifact binding, create and parse use artifact_ref_invalid at /jobFingerprint when the job differs and /sourceGeometryFingerprint when geometry differs.

artifactRoot is exactly jobs/<jobFingerprint>. A stage is only published by renaming a newly-created `<directory>.next` sibling to `<directory>`. Existing stage or final directories are artifact_conflict and are never overwritten or removed by contract code. The public publish API is exactly `publishArtifactStage(outputDirectory, kind, binding, stageDirectory): string`. It validates the mapped stage directory, rejects an existing mapped stage or final directory with artifact_conflict at `/stageDirectory` or `/directory`, atomically renames the stage to the mapped final directory, returns the absolute final directory and never removes a sentinel or unrelated path. artifactLocation rejects malformed kind as artifact_ref_invalid at `/kind` and malformed jobFingerprint as fingerprint_invalid at `/jobFingerprint`.

The sourceGeometryFingerprint represents each binary-STL triangle as nine IEEE-754 little-endian float32 vertex values; it omits the normal; cyclically rotates the three 12-byte vertex groups to the lexicographically smallest representation without reversing winding; sorts all 36-byte records lexicographically; prefixes the record count as unsigned little-endian uint32; then SHA-256 hashes the bytes. stlByteSha256 separately hashes every file byte including the 80-byte STL header.
The public hash API is exactly fingerprintStlGeometry(stlBytes: Uint8Array): HexSha256 and fingerprintStlBytes(stlBytes: Uint8Array): HexSha256. The first parses and applies the canonical triangle algorithm; the second hashes the exact supplied byte sequence.

### Export and inspection

FdmMeshExportV1 has exactly schemaVersion 1, kind fdm-mesh-export, artifact, snapshotFingerprint, objectName, verticalAxis, targetHeightMm, scaleToMillimeters, sourceBounds, physicalBoundsMm, triangleCount, geometryFingerprint, stl { path, byteLength, sha256 } and manifestPath. Its artifact kind is mesh-export. Bounds use Bounds6.

FdmInspectionV1 has exactly schemaVersion 1, kind fdm-inspection, artifact, meshExport, geometryFingerprint, physicalBoundsMm, triangleCount, components, boundaryEdgeCount, nonManifoldEdgeCount, degenerateTriangleCount, windingConsistent, envelopeMm [250,250,250], fitsEnvelope and artifactPath. Its artifact kind is inspection and meshExport kind is mesh-export. Both references bind the same job and source geometry fingerprint.

StlTriangleV1 is exactly `{ vertices: readonly [[number, number, number], [number, number, number], [number, number, number]] }`. InspectionEvidenceV1 is exactly `{ export: FdmMeshExportV1, artifact: FdmJobArtifactRefV1, stlBytes: Uint8Array, triangles: readonly StlTriangleV1[], physicalBoundsMm: Bounds6, components: number, boundaryEdgeCount: number, nonManifoldEdgeCount: number, degenerateTriangleCount: number, windingConsistent: boolean }`. The public API is exactly `parseFdmMeshExportV1(value, binding): FdmMeshExportV1`, `createFdmInspectionV1(evidence): FdmInspectionV1` and `parseFdmInspectionV1(value, binding): FdmInspectionV1`. Creation verifies full STL byte hash, canonical geometry hash, triangle count, physical bounds and matching bindings before it emits inspection. It does not re-scale vertices. Only outputDirectory is absolute; every artifact field follows the relative path mapping above. parseFdmInspectionV1 additionally requires geometryFingerprint to equal the binding sourceGeometryFingerprint and requires fitsEnvelope to equal the Bounds6-extent comparison against envelopeMm. Parsed export stl.path is exactly `jobs/<jobFingerprint>/mesh/mesh-export.v1.stl`; parsers validate it as a mapped relative path rather than resolving it.

### Candidates and selection

CutPlaneV1 has exactly id, normal [x,y,z] and offsetMm. FdmPartV1 has exactly id, sideMask and boundsMm. ConnectorProposalV1 has exactly id, partA, partB, centerMm [x,y,z], axis [x,y,z], diameterMm, embedDepthMm and clearanceMm.

FdmCutCandidateV1 has exactly schemaVersion 1, kind fdm-cut-candidate, candidateId, meshExport, inspection, cutPlanes, parts, connectorProposals, totalCutFaceAreaMm2, minimumConnectorClearanceMm and either score or rejection. Candidate ids are candidate-01 through candidate-24; planes plane-01 through plane-06; parts part-01 through part-08; connectors connector-01 through connector-14. Axes are finite unit vectors. Plane normals are canonically oriented by first non-zero component. Side masks are one 0 or 1 per ordered plane, meaning negative or positive half-space.

Inputs have at most 5,000,000 triangles. A candidate has at most six planes, eight parts and fourteen connectors. Eligibility requires two through eight envelope-fitting parts, one through fourteen connectors and a strictly positive finite minimum clearance. Eligible score is exactly 10000 + round(minimumConnectorClearanceMm * 100) - (partCount * 100) - round(totalCutFaceAreaMm2 / 10). Candidates sort by descending score then ascending id. Ineligible candidates have no score and one rejection: topology_unsuitable, part_count_invalid, envelope_exceeded, connector_missing, connector_clearance_nonpositive, plane_limit_exceeded, part_limit_exceeded or connector_limit_exceeded.

FdmCutPlanV1 has exactly schemaVersion 1, kind fdm-cut-plan, candidate, approvedCandidateId, artifact and artifactPath. artifact kind is cut-plan and its job and source geometry bindings match candidate references.
The public cut-plan API is exactly parseFdmCutCandidateV1(value, binding, inspection): FdmCutCandidateV1, createFdmCutPlanV1(candidate, artifact): FdmCutPlanV1 and parseFdmCutPlanV1(value, binding): FdmCutPlanV1. Candidate parsing requires matching mesh-export and inspection references, the supplied binding, and the supplied inspection; creation requires an eligible candidate and a mapped cut-plan artifact; plan parsing requires identical candidate and artifact lineage.

### Application, connectors and delivery

FdmCutApplicationV1 has exactly schemaVersion 1, kind fdm-cut-result, artifact, cutPlan, geometryFingerprint, collectionName, outputBlendPath, parts, publishedFiles and artifactPath. artifact kind is cut-result, cutPlan kind is cut-plan, and collectionName is FDM_ followed by the first 12 lowercase characters of jobFingerprint. Each part contains exactly id, objectName, sideMask and connectorIds. publishedFiles is exactly the sorted two-path array [artifactPath, outputBlendPath].

ConnectorPairV1 has partA, partB and exactly two ConnectorProposalV1 pins. The pair pins have unequal diameters and centres separated by at least 2 * max(diameterMm) + 4 mm. Each pin requires 2.4 mm wall clearance, at least 0.25 mm radial fit clearance and depth of at least max(8, 1.5 * diameterMm). Coupon clearances are exactly 0.15, 0.25 and 0.35 mm.

FdmDeliveryV1 has exactly schemaVersion 1, kind fdm-delivery, artifact, cutResult, geometryFingerprint, partStlPaths, connectorStlPaths, connectorPairs, couponClearancesMm, couponStlPath, assemblySvgPath, guidePath, publishedFiles and artifactPath. artifact kind is delivery and cutResult kind is cut-result. connectorPairs is a readonly ConnectorPairV1 array whose pin ids must exactly match the connector IDs referenced by application parts and connectorStlPaths. couponClearancesMm is exactly [0.15, 0.25, 0.35]. publishedFiles is exactly the sorted unique union of artifactPath, couponStlPath, assemblySvgPath, guidePath, all partStlPaths and all connectorStlPaths. The public API is exactly parseFdmCutApplicationV1(value, binding), parseFdmDeliveryV1(value, binding), validateConnectorPairV1(value, parts, wallClearanceMmByPinId) and validateCouponClearancesMm(value). wallClearanceMmByPinId must contain one finite wall-clearance value for every pair pin and each value must be at least 2.4 mm; ConnectorProposalV1.clearanceMm is the radial fit clearance and must be at least 0.25 mm. Application publishes cut.next to cut with cut-result.v1.json and cut-result.v1.blend. Delivery publishes delivery.next to delivery with fdm-delivery.v1.json, assembly.svg, README.md, coupon.stl, parts/<part-id>.stl and connectors/<connector-id>.stl. Delivery never contains G-code or printer settings.

## Architecture

\`\`\`mermaid
flowchart LR
  P[Creality K2 profile] --> J[FdmJobV1]
  J --> A[Artifact and hash contracts]
  A --> E[Export and inspection contracts]
  E --> C[Candidate and cut-plan contracts]
  C --> R[Application connector and delivery contracts]
  R --> W[Future FDM workflow]
\`\`\`

## Verification strategy

- Unit tests prove strict parsing, cloning and freezing, canonical JSON, hash vectors, bounds and axis constraints, schema lineage, score order, connector rules and publish naming.
- Cross-contract fixtures are built in temporary test directories only. No test relies on a persistent fixture outside its declared task files.
- Contract-integration tests use a syntactically valid FdmJobV1 outputDirectory under /mnt/c/fdm-contract-fixture but do not create it. Filesystem publication is tested independently with a Node temporary directory supplied directly to publishArtifactStage and never through FdmJobV1 outputDirectory. Every temporary publication directory is removed in a finally block.
- Every parser rejects extra keys, invalid references, mismatched fingerprints, non-finite numbers and inconsistent artifact lineage.
- Use `node scripts/validate-marketplaces.ts` for validation and `node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/*/tests/*.test.ts` for the full suite; tasks must not use npm. Global review hooks apply.

## Task dependency order

| # | Slug | Requires | Files touched | Hint |
| --- | --- | --- | --- | --- |
| 001 | core-job-and-k2-profile | — | plugins/blender/scripts/lib/fdm-contract.ts, plugins/blender/scripts/lib/k2-profile.ts, plugins/blender/tests/fdm-contract.test.ts, plugins/blender/tests/k2-profile.test.ts | gpt-5.6-sol / high |
| 002 | artifact-store-and-hash | 001 | plugins/blender/scripts/lib/fdm-artifact.ts, plugins/blender/scripts/lib/geometry-fingerprint.ts, plugins/blender/tests/fdm-artifact.test.ts, plugins/blender/tests/geometry-fingerprint.test.ts | gpt-6-astra / high |
| 003 | export-and-inspection-contracts | 001, 002 | plugins/blender/scripts/lib/fdm-export.ts, plugins/blender/scripts/lib/fdm-inspection.ts, plugins/blender/tests/fdm-export.test.ts, plugins/blender/tests/fdm-inspection.test.ts | gpt-6-astra / high |
| 004 | cut-plan-contracts | 001, 002, 003 | plugins/blender/scripts/lib/fdm-cut-plan.ts, plugins/blender/tests/fdm-cut-plan.test.ts | gpt-6-astra / xhigh |
| 005 | application-and-delivery-contracts | 001, 002, 003, 004 | plugins/blender/scripts/lib/fdm-application.ts, plugins/blender/scripts/lib/fdm-delivery.ts, plugins/blender/tests/fdm-application.test.ts, plugins/blender/tests/fdm-delivery.test.ts | gpt-6-astra / xhigh |
| 006 | contract-integration | 001, 002, 003, 004, 005 | plugins/blender/tests/fdm-contract-integration.test.ts, plugins/blender/README.md | gpt-5.6-sol / high |

The dispatch order is 001 → 002 → 003 → 004 → 005 → 006, with no same-wave file overlap. Each task fits the 20 KB planning warning budget.

## Sources consulted

- [Creality K2 User Manual](https://wiki.creality.com/products/fully-enclosed/k2/%E5%A4%9A%E8%AF%AD%E7%A7%8D%E8%AF%B4/k2-sm-001_%E8%AF%B4%E6%98%8E%E4%B9%A6%28%E8%8B%B1%E6%96%87%29.pdf)
- [Creality K2 series comparison](https://www.creality.com/campaigns/k2-series-buying-guide)
