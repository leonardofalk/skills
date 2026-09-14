---
task: 4
slug: cut-plan-contracts
requires: [1, 2, 3]
status: pending
model: gpt-6-astra
effort: xhigh
files:
  - plugins/blender/scripts/lib/fdm-cut-plan.ts
  - plugins/blender/tests/fdm-cut-plan.test.ts
---

# Task Fourth — Cut Plan Contracts

Read `000-overview.md` first.

## Goal

Implement the strict, deterministic contracts for FDM cut candidates and the selected cut plan. The module must parse, clone and freeze the contract values; validate candidate evidence against the export and inspection contracts; enforce the fixed identifiers, geometry constraints, limits, eligibility, rejection vocabulary and score; and order candidates deterministically for selection. It must not cut a mesh, call Blender, write artifacts or mutate existing artifacts.

## Interfaces

- `CutPlaneV1` has exactly `id`, `normal [x,y,z]` and `offsetMm`. Its ID is `plane-01` through `plane-06`; its normal is a finite unit vector whose first non-zero component canonically orients it; and its offset is finite.
- `FdmPartV1` has exactly `id`, `sideMask` and `boundsMm`. Its ID is `part-01` through `part-08`; `boundsMm` is `Bounds6`; and `sideMask` has one `0` or `1` for every ordered cut plane, representing the negative or positive half-space respectively.
- `ConnectorProposalV1` has exactly `id`, `partA`, `partB`, `centerMm [x,y,z]`, `axis [x,y,z]`, `diameterMm`, `embedDepthMm` and `clearanceMm`. Its ID is `connector-01` through `connector-14`; its vectors and scalar measurements are finite, and its axis is a unit vector. `partA` and `partB` must be distinct IDs declared in the candidate's `parts` array.
- `FdmCutCandidateV1` has exactly `schemaVersion`, `kind`, `candidateId`, `meshExport`, `inspection`, `cutPlanes`, `parts`, `connectorProposals`, `totalCutFaceAreaMm2`, `minimumConnectorClearanceMm`, and either `score` or `rejection`. It uses `schemaVersion: 1`, `kind: fdm-cut-candidate`, candidate IDs `candidate-01` through `candidate-24`, `FdmMeshExportV1`, and `FdmInspectionV1`.
- `FdmCutPlanV1` has exactly `schemaVersion`, `kind`, `candidate`, `approvedCandidateId`, `artifact` and `artifactPath`. It uses `schemaVersion: 1`, `kind: fdm-cut-plan`, and a `FdmJobArtifactRefV1` whose kind is `cut-plan`. `artifactPath` must equal the mapped cut-plan manifest path for `artifact`.

## Candidate eligibility and rejection precedence

- Cut-plane, part and connector IDs must be unique within their respective candidate arrays. A duplicate is invalid input and cannot satisfy a count or connector-endpoint rule.
- A candidate part fits if and only if each Bounds6 extent is no greater than [250,250,250]: maxX - minX <= 250, maxY - minY <= 250, and maxZ - minZ <= 250. Equality fits. A candidate has envelope-fitting parts only if every declared part fits by this extent-only rule; position, plane count and connector placement do not change it.
- A candidate is eligible only when its inspection is topologically suitable, it has two through eight parts, every part fits, it has one through fourteen connectors, and minimumConnectorClearanceMm is finite and strictly positive. Eligible candidates contain score and no rejection; ineligible candidates contain exactly one rejection and no score.
- Topology is unsuitable when inspection components is not 1, any of boundaryEdgeCount, nonManifoldEdgeCount or degenerateTriangleCount is non-zero, or windingConsistent is false.
- For an ineligible candidate, choose exactly the first applicable rejection in this order: topology_unsuitable; plane_limit_exceeded; part_limit_exceeded; connector_limit_exceeded; part_count_invalid; envelope_exceeded; connector_missing; connector_clearance_nonpositive. Limits mean counts above six planes, eight parts or fourteen connectors. part_count_invalid means fewer than two parts after limit checks; envelope_exceeded means one or more part bounds fail the extent rule; connector_missing means zero connectors after limit checks; connector_clearance_nonpositive means a non-finite or non-positive minimum clearance.
- The eligible score is exactly 10000 + round(minimumConnectorClearanceMm * 100) - (partCount * 100) - round(totalCutFaceAreaMm2 / 10). Sort eligible candidates by descending score and then ascending fixed candidateId, without locale or insertion-order dependence.

## Work

- [ ] Create `plugins/blender/tests/fdm-cut-plan.test.ts` with failing tests for valid parsing, deep cloning and recursive freezing of every `CutPlaneV1`, `FdmPartV1`, `ConnectorProposalV1`, `FdmCutCandidateV1`, and `FdmCutPlanV1` value.
- [ ] Add failing candidate-parser tests that reject extra keys, missing keys, wrong schema versions or kinds, malformed fixed IDs, non-finite numeric values, non-unit vectors, non-canonical plane normals, invalid `Bounds6`, and a side mask whose length differs from the ordered plane count or whose values are not `0` or `1`.
- [ ] Add failing candidate-evidence tests that require `meshExport` to be `fdm-mesh-export`, `inspection` to be `fdm-inspection`, their job and source-geometry fingerprints to match each other, inspection bounds and triangle count to match export evidence, and input triangle counts to be at most `5,000,000`.
- [ ] Add failing connector-proposal tests that reject an unknown `partA` or `partB`, or equal `partA` and `partB`; each endpoint must be a distinct declared candidate part ID.
- [ ] Add direct failing limit and multi-violation tests. Assert: a topology defect combined with every other violation yields topology_unsuitable; excess planes plus excess parts/connectors yields plane_limit_exceeded; excess parts plus excess connectors yields part_limit_exceeded; and excess connectors combined with too few parts, oversized parts, or bad clearance yields connector_limit_exceeded; test zero connectors separately as connector_missing.
- [ ] Add direct failing envelope and eligibility tests: each X, Y and Z extent exactly 250 fits, each just above 250 fails, and coordinates on either side of zero do not affect the result. Assert all parts must fit. Add remaining multi-violation tests: too few oversized parts yields part_count_invalid; oversized parts with zero connectors and bad clearance yield envelope_exceeded; zero connectors with bad clearance yields connector_missing; and bad clearance alone yields connector_clearance_nonpositive.
- [ ] Add failing score tests for the exact eligible formula `10000 + round(minimumConnectorClearanceMm * 100) - (partCount * 100) - round(totalCutFaceAreaMm2 / 10)`, including rounding boundaries; assert that eligible candidates contain `score` and no `rejection`, while ineligible candidates contain exactly one listed `rejection` and no `score`.
- [ ] Add failing ordering tests that sort candidates by descending eligible score and then ascending `candidateId`, including equal-score candidates and stable deterministic handling of the fixed candidate IDs.
- [ ] Add failing cut-plan tests that require its artifact to be a `cut-plan` artifact, bind the same job and source-geometry fingerprints as its candidate references, require `approvedCandidateId` to identify its candidate, and reject an `artifactPath` that differs from the mapped cut-plan artifact manifest path.
- [ ] Implement `plugins/blender/scripts/lib/fdm-cut-plan.ts` with strict unknown-input parsers, exact-key checks, `FdmContractError` failures with the established error-code and JSON-Pointer conventions, and exported helpers required by the tests for parsing, scoring, ordering and selecting cut candidates.
- [ ] Implement deep copies and deep freezing for all successful parser results so later mutation of input data cannot affect returned values and returned nested arrays and objects cannot be mutated.
- [ ] Implement candidate validation from `FdmMeshExportV1` and `FdmInspectionV1` evidence without rescaling or recalculating mesh geometry. Preserve fixed IDs and side-mask interpretation; reject duplicate plane, part and connector IDs; use the exact extent-based envelope rule; require every connector endpoint to name a distinct declared part; and apply rejection precedence exactly.
- [ ] Implement score/rejection exclusivity and deterministic candidate ordering without using locale-dependent comparison or iteration-order-dependent selection.
- [ ] Implement `FdmCutPlanV1` validation without creating a directory, publishing an artifact or changing a candidate. Require `artifactPath` to equal the mapped manifest path for its cut-plan artifact.

## Verification

- [ ] Run `node scripts/validate-marketplaces.ts`; expect exit code 0 with formatting, type and repository validation passing.
- [ ] Run `node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/*/tests/*.test.ts`; expect exit code 0 with the new cut-plan suite and all existing suites passing.
- [ ] Review direct multi-violation cases to confirm the only rejection values and their priority are topology_unsuitable, plane_limit_exceeded, part_limit_exceeded, connector_limit_exceeded, part_count_invalid, envelope_exceeded, connector_missing and connector_clearance_nonpositive. Confirm no behavior performs mesh, Blender or artifact-store side effects.

## Commit

- [ ] Stage exactly `plugins/blender/scripts/lib/fdm-cut-plan.ts` and `plugins/blender/tests/fdm-cut-plan.test.ts`, then verify `git diff --cached --name-only` lists only those two paths.
- [ ] Commit the staged files with `git commit -m "feat(blender): add FDM cut plan contracts"`.
