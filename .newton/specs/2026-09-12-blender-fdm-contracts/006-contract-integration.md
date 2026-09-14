---
task: 6
slug: contract-integration
requires: [1, 2, 3, 4, 5]
status: pending
model: gpt-5.6-sol
effort: high
files:
  - plugins/blender/tests/fdm-contract-integration.test.ts
  - plugins/blender/README.md
---

# Task Sixth — Contract Integration

Read `000-overview.md` first.

## Goal

Prove one complete deterministic FDM contract lineage from a parsed Creality K2 job through a parsed delivery, using in-memory STL bytes and isolated temporary publication storage, and document the contract foundation without exposing an operational skill.

## Interfaces

The integration test must import and exercise the complete public lineage API defined by the overview:

- Core job: `parseHexSha256`, `parseBounds6`, `canonicalJson`, `parseFdmJobV1`, `fingerprintFdmJobV1`, and `CREALITY_K2_FDM_PROFILE_V1`.
- Artifact and hash: `artifactLocation`, `createFdmJobArtifactRefV1`, `parseFdmJobArtifactRefV1`, `resolveArtifactPath`, `publishArtifactStage`, `fingerprintStlGeometry`, and `fingerprintStlBytes`.
- Export and inspection: `parseFdmMeshExportV1`, `createFdmInspectionV1`, and `parseFdmInspectionV1`.
- Candidate and plan: `parseFdmCutCandidateV1`, `createFdmCutPlanV1`, and `parseFdmCutPlanV1`.
- Application and delivery: `parseFdmCutApplicationV1`, `parseFdmDeliveryV1`, `validateConnectorPairV1`, and `validateCouponClearancesMm`.

Use the overview-defined `HexSha256`, `AxisV1`, `Bounds6`, `FdmContractError`, `CrealityK2FdmProfileV1`, `FdmJobV1`, `ArtifactKindV1`, `FdmJobArtifactRefV1`, `FdmMeshExportV1`, `StlTriangleV1`, `InspectionEvidenceV1`, `FdmInspectionV1`, `CutPlaneV1`, `FdmPartV1`, `ConnectorProposalV1`, `FdmCutCandidateV1`, `FdmCutPlanV1`, `FdmCutApplicationV1`, `ConnectorPairV1`, and `FdmDeliveryV1` types where they make the fixture graph and assertions explicit.

## Work

- [ ] **Step 1: Add the failing integration test.** Add `plugins/blender/tests/fdm-contract-integration.test.ts` with one accepted-lineage assertion named `preserves the FDM contract lineage from job through delivery`. Build no second valid lineage anywhere in the file.
- [ ] **Step 2: Run the failing suite directly with Node.** Run `node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/*/tests/*.test.ts`; expect the named lineage assertion to fail before its fixture graph is complete.
- [ ] **Step 3: Separate the job contract path from publication storage.** Give the sole raw `FdmJobV1` the syntactically valid output directory `/mnt/c/fdm-contract-fixture`. Assert that this path is not created or used for filesystem publication. Create one independent Node temporary publication directory, register a `finally` cleanup immediately, pass that temporary directory directly to `resolveArtifactPath` and `publishArtifactStage`, keep every created directory below it, and remove the whole temporary directory in the `finally` block even when an assertion fails.
- [ ] **Step 4: Exercise the core job API.** Use `CREALITY_K2_FDM_PROFILE_V1` to construct the raw job; pass its snapshot fingerprint through `parseHexSha256`, its bounds through `parseBounds6`, the complete input through `parseFdmJobV1`, and derive the sole job fingerprint with `fingerprintFdmJobV1`. Assert `canonicalJson({ b: [true, 'x'], a: 1 })` equals `{"a":1,"b":[true,"x"]}` and its documented SHA-256 vector before reusing canonical values in the lineage.
- [ ] **Step 5: Derive both STL fingerprints from one byte fixture.** Build a minimal valid binary STL in memory. Call `fingerprintStlGeometry(stlBytes)` exactly for the canonical `sourceGeometryFingerprint` and `fingerprintStlBytes(stlBytes)` exactly for `stlByteSha256`; reuse those two derived values throughout the accepted lineage. Use the same parsed in-memory triangles for the export and inspection evidence. Do not write an STL file.
- [ ] **Step 6: Exercise every artifact location and reference API.** For each `ArtifactKindV1` in order (`mesh-export`, `inspection`, `cut-plan`, `cut-result`, `delivery`), call `artifactLocation`, `createFdmJobArtifactRefV1`, `parseFdmJobArtifactRefV1`, and `resolveArtifactPath` with the sole `{ jobFingerprint, sourceGeometryFingerprint }` binding. Assert the exact `jobs/<jobFingerprint>/<directory>/<manifest>` mapping, and assert every resolved path remains below the independent temporary publication directory.
- [ ] **Step 7: Exercise independent publication for the full lineage.** Under the temporary publication directory, create the mapped `jobs/<jobFingerprint>/<directory>.next` directory only when its artifact kind is about to publish. Call `publishArtifactStage` once for each of the five kinds in lineage order. Assert the returned mapped final directory, disappearance of the `.next` sibling after atomic rename, preservation of an unrelated sentinel, and rejection rather than overwrite or removal when a mapped stage or final directory conflicts. Never pass the job's `/mnt/c/fdm-contract-fixture` output directory to this API.
- [ ] **Step 8: Parse the mesh export.** Construct one raw `FdmMeshExportV1` from the parsed job, mesh-export reference, parsed bounds, in-memory triangle count, `sourceGeometryFingerprint`, and `stlByteSha256`. Call `parseFdmMeshExportV1` with the sole binding and assert the exact mapped manifest path and `jobs/<jobFingerprint>/mesh/mesh-export.v1.stl` path.
- [ ] **Step 9: Create and parse inspection.** Supply an `InspectionEvidenceV1` containing the parsed export, inspection artifact, the same in-memory STL bytes and triangles, matching physical bounds, and valid topology evidence to `createFdmInspectionV1`; then call `parseFdmInspectionV1` with the same binding. Assert its export reference, geometry fingerprint, triangle count, physical bounds, mapped artifact path, and deterministic `fitsEnvelope` value.
- [ ] **Step 10: Parse one eligible candidate.** Construct one raw `FdmCutCandidateV1` containing valid `CutPlaneV1`, `FdmPartV1`, and `ConnectorProposalV1` values, the accepted export and inspection references, two through eight envelope-fitting parts, one through fourteen connectors, positive finite clearance, and the exact deterministic score. Call `parseFdmCutCandidateV1` with the sole binding and parsed inspection.
- [ ] **Step 11: Create and parse the plan.** Pass the parsed eligible candidate and cut-plan artifact to `createFdmCutPlanV1`, then pass that value to `parseFdmCutPlanV1` with the sole binding. Assert the approved candidate id, mapped artifact path, and identical candidate/artifact lineage.
- [ ] **Step 12: Parse the application.** Construct one raw `FdmCutApplicationV1` from the parsed plan and cut-result artifact, using the required collection name, mapped blend and manifest paths, part side masks and connector ids, and exact sorted `publishedFiles`. Call `parseFdmCutApplicationV1` with the sole binding.
- [ ] **Step 13: Validate connectors and coupons.** Construct the accepted application's `ConnectorPairV1` values and wall-clearance map. Call `validateConnectorPairV1` for every pair and `validateCouponClearancesMm` for exactly `[0.15, 0.25, 0.35]`. Use the validated values in delivery, and ensure the pair pin ids exactly match the application connector ids and mapped connector STL paths.
- [ ] **Step 14: Parse the delivery.** Construct one raw `FdmDeliveryV1` from the parsed application and delivery artifact with mapped part, connector, coupon, assembly, guide, and manifest paths plus the exact sorted unique `publishedFiles`. Call `parseFdmDeliveryV1` with the sole binding.
- [ ] **Step 15: Assert every parse/create ownership contract.** For every composite value returned by a `parse*` or `create*` API in this test, including parsed bounds, job, all five created and parsed artifact references, parsed export, created and parsed inspection, parsed candidate, created and parsed plan, parsed application, and parsed delivery, assert recursive `Object.isFrozen` coverage for every nested object and array. Assert each result is a deep clone by proving no returned nested object or array aliases its mutable raw input or evidence, mutating the retained raw source after the call, and confirming the returned result remains unchanged. Keep scalar parse results covered by exact-value assertions.
- [ ] **Step 16: Assert the one accepted lineage and complete API chain.** In the named assertion, prove `parseFdmJobV1` and `fingerprintFdmJobV1`; all four artifact reference/location APIs and `publishArtifactStage` for all five kinds; both exact STL fingerprint helpers; `parseFdmMeshExportV1`; `createFdmInspectionV1` and `parseFdmInspectionV1`; `parseFdmCutCandidateV1`; `createFdmCutPlanV1` and `parseFdmCutPlanV1`; `parseFdmCutApplicationV1`; connector and coupon validation; and `parseFdmDeliveryV1`. Assert every accepted value retains its required kind, the sole job fingerprint, and the sole source-geometry fingerprint through delivery.
- [ ] **Step 17: Reject exact binding mismatches.** Derive both negative inputs only by deep-cloning the accepted delivery artifact reference. Change only `jobFingerprint` in one clone and pass it to `parseFdmJobArtifactRefV1` with the sole accepted binding; assert `FdmContractError`, code `artifact_ref_invalid`, and pointer `/jobFingerprint`. Change only `sourceGeometryFingerprint` in the other clone; assert `FdmContractError`, code `artifact_ref_invalid`, and pointer `/sourceGeometryFingerprint`. These rejected mutations do not count as accepted lineages.
- [ ] **Step 18: Reject downstream, connector, and coupon inconsistencies.** Derive all remaining negative inputs only by deep-cloning values from the accepted fixture. Assert a downstream public parser rejects inconsistent artifact lineage. Assert `validateConnectorPairV1` rejects an invalid pin relationship or insufficient/missing wall-clearance entry, and `validateCouponClearancesMm` rejects a changed coupon sequence. Keep every negative mutation tied to the sole accepted lineage.
- [ ] **Step 19: Keep the integration contract-only.** Use pure contract values, in-memory STL bytes, and only the independent temporary metadata directories. Add no Blender or MCP call and no G-code, slicer, printer, 3MF, STL-file write, persistent fixture, or filesystem access beneath the job's syntactic `/mnt/c/fdm-contract-fixture` output directory.
- [ ] **Step 20: Document the foundation and publication boundary.** Update `plugins/blender/README.md` with the fixed Creality K2 profile, explicit target-height job, deterministic job-to-delivery lineage, preserved source-geometry fingerprint, and contractual `jobs/<jobFingerprint>` publication root. Explain that tests publish beneath a separate temporary directory, while mapped `<directory>.next` siblings are atomically renamed to mapped stage directories and existing stage or final directories are rejected without overwrite or removal. State that the foundation exposes no Blender manipulation, export workflow, slicing, printer communication, or user-facing operational skill.

## Verification

- [ ] **Step 21: Run validation directly with Node.** Run `node scripts/validate-marketplaces.ts`; expect exit status 0.
- [ ] **Step 22: Run the full test suite directly with Node.** Run `node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/*/tests/*.test.ts`; expect exit status 0 with `fdm-contract-integration.test.ts` and all existing FDM contract suites passing at or above both coverage thresholds.
- [ ] **Step 23: Review API coverage and the plan boundary.** Review the integration test and README; expect every API listed under Interfaces to be exercised, exactly one accepted lineage, the syntactic `/mnt/c/fdm-contract-fixture` job output left uncreated, publication isolated in a temporary directory with guaranteed `finally` cleanup, exact mismatch code/pointer assertions, recursive clone/freeze assertions for every composite parse/create result, and no Blender/MCP invocation, G-code, slicer, printer, 3MF, STL-file write, or persistent fixture.

## Commit

- [ ] **Step 24: Stage the exact task files.** Run `git add -- plugins/blender/tests/fdm-contract-integration.test.ts plugins/blender/README.md`; expect only the two task files to be staged.
- [ ] **Step 25: Verify the staging boundary.** Run `git diff --cached --name-only`; expect exactly `plugins/blender/tests/fdm-contract-integration.test.ts` and `plugins/blender/README.md`.
- [ ] **Step 26: Commit the staged task files.** Run `git commit -m "test(blender): prove FDM contract integration"`; expect `test(blender): prove FDM contract integration` in the commit summary.
