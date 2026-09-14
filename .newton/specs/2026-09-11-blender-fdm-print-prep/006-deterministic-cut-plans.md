---
task: 6
slug: deterministic-cut-plans
requires: [1, 2, 5]
status: pending
model: gpt-6-astra
effort: high
files:
  - plugins/blender/scripts/lib/cut-plan.ts
  - plugins/blender/scripts/render-plan.ts
  - plugins/blender/tests/cut-plan.test.ts
  - plugins/blender/tests/render-plan.test.ts
---

# Task Sixth — Deterministic Cut Plans

Read `000-overview.md` first.

## Goal

Generate, validate, score and render bounded FDM cut candidates and their
review artifacts without applying any change to Blender. A candidate can become
a `FdmCutPlanV1` only by its stable candidate id. Selection is not approval:
no candidate may be applied until task 007 receives the user's later explicit
approval through its dedicated command flag.

## Interfaces

Consume these completed contracts without redefining their meanings:

- From task 001, `FdmJobV1`: use its validated profile name, target mesh
  identity, `targetHeightMm`, output directory and snapshot fingerprint. Reject
  a job that has not passed task 001's strict parser. `cut-plan.ts` candidate
  generation consumes only `FdmInspectionV1`; `render-plan.ts` separately uses
  the validated job only to resolve its output directory and select a candidate.
- From task 002, `CrealityK2FdmProfileV1`: use the immutable 250 x 250 x 250
  mm planner envelope and its 0.4 mm nozzle data when deriving fit and
  connector-clearance constraints. Do not accept K2 Plus or K2 Pro values.
- From task 005, `FdmInspectionV1`: require exactly its artifact and
  mesh-export references, geometry fingerprint, `physicalBoundsMm`, triangle
  count, component and topology diagnostics, printer envelope and
  `fitsEnvelope` result. The inspection has no source-bounds field and
  planning must not request, infer or synthesize one. Reject invalid or
  fingerprint-mismatched planning input; record open, non-manifold,
  degenerate or multi-component geometry on a rejected candidate as
  `topology_unsuitable`.

`FdmJobArtifactRefV1` is exactly
`{ schemaVersion: 1, kind: ArtifactKindV1, jobFingerprint: HexSha256,
sourceGeometryFingerprint: HexSha256, path: string }`, where `ArtifactKindV1`
is exactly one of `"mesh-export"`, `"inspection"`, `"cut-plan"`,
`"cut-result"` or `"delivery"`, and `HexSha256` is exactly 64 lowercase
hexadecimal characters. Every candidate and selected plan artifact reference
must bind the same job and source-geometry fingerprint. Reject unknown fields,
wrong kinds, malformed hashes or mixed references.

Produce these contracts for later tasks:

- `CutPlaneV1` is exactly `{ id, normal, offsetMm }`. `id` is `plane-01`
  through `plane-06`; `normal` is a finite unit-length `[x, y, z]` vector,
  canonically oriented so its first non-zero component is positive; and
  `offsetMm` is finite in physical world coordinates. Planes are ordered by
  id. A candidate and selected plan reject more than six planes, duplicate or
  out-of-range ids, non-finite values and non-unit or non-canonical normals.
- `FdmPartV1` is exactly `{ id, sideMask, boundsMm }`. `id` is `part-01`
  through `part-08`; `sideMask` is a `0`/`1` string with exactly one character
  for every ordered plane; each `0` selects that plane's negative half-space
  and each `1` selects its positive half-space. `boundsMm` is six finite
  millimetre values in this exact order:
  `[minX, minY, minZ, maxX, maxY, maxZ]`. Require each minimum to be no
  greater than its corresponding maximum, ids to be unique and ordered, and
  reject more than eight parts.
- `ConnectorProposalV1` is exactly
  `{ id, partA, partB, centerMm, axis, diameterMm, embedDepthMm }`. `id` is
  `connector-01` through `connector-14`; `partA` and `partB` are distinct
  declared part ids; `centerMm` is finite `[x, y, z]` millimetres; `axis` is a
  finite unit-length `[x, y, z]`; and `diameterMm` and `embedDepthMm` are
  positive finite millimetres. Reject more than 14 connectors, duplicate or
  out-of-range ids, unknown parts, non-finite or non-unit coordinates, and
  equal diameters for different connectors joining the same pair of parts.
- `FdmCutPlanV1`, owned by `cut-plan.ts`, has exactly
  `{ schemaVersion: 1, kind: "fdm-cut-plan", candidateId, meshExport,
  inspection, cutPlanes, parts, connectorProposals, score }`. `meshExport`
  and `inspection` are `FdmJobArtifactRefV1` values with kinds `"mesh-export"`
  and `"inspection"`; `candidateId` is the selected candidate's stable id;
  `cutPlanes`, `parts` and `connectorProposals` contain the exact
  canonical records above; and `score` is the selected finite eligible score.
  It contains no approval flag or Blender-operation field. Task 007 will
  parse and re-check every field before its separately authorized application
  path, so reject unknown, omitted, substituted or semantically altered fields
  before producing a plan.
- `FdmCutCandidateV1`, owned by `cut-plan.ts`, is the canonical deterministic
  record for one geometry-bound proposal. It carries the two artifact
  references, the ordered `CutPlaneV1`, `FdmPartV1` and
  `ConnectorProposalV1` arrays, finite `totalCutFaceAreaMm2`, and
  `minimumConnectorClearanceMm`, which is a finite quantized millimetre
  value when clearance was derived or `null` when it is absent. It also carries
  `eligible`, ordered stable `rejectionReasons`, and `score` only when
  eligible. `candidateId` is stable for its canonical geometry-bound proposal.
  The candidate
  parser rejects unknown fields and excess values: an inspection with more
  than 5,000,000 triangles, more than 24 candidates in an input/report, more
  than six planes, eight parts or 14 connectors in a candidate.
- `FdmCutPlanReportV1`, emitted by `render-plan.ts`, is compact canonical JSON
  that records the job/snapshot/geometry fingerprints, immutable K2 profile
  identity, all ordered candidates, eligibility inputs, score components,
  rejection reasons and the SHA-256 of the paired SVG. The paired SVG is a
  deterministic review artifact. Task 009 consumes the selected
  `FdmCutPlanV1` and these report artifacts to present choices; it may add a
  model-written aesthetic explanation only.

The canonical candidate representation uses explicit millimetre units, fixed
field ordering, arrays sorted by their documented ids, finite values quantized
to 0.001 mm (and 0.001 mm2 for area), and canonical JSON before candidate ids
or report digests. Reject unknown fields, duplicate ids, non-finite values,
non-positive connector dimensions, missing fingerprints, stale geometry and
any selected id that is absent or ineligible.

`CandidateRejectionReasonV1` is a closed, ordered vocabulary. It is exactly
`"topology_unsuitable"`, `"part_count_invalid"`, `"envelope_exceeded"`,
`"connector_missing"`, `"connector_clearance_nonpositive"`,
`"plane_limit_exceeded"`, `"part_limit_exceeded"` and
`"connector_limit_exceeded"`; no synonym, additional reason or raw diagnostic
may enter a candidate report. A malformed externally supplied candidate is
rejected by the strict parser. During bounded deterministic generation, retain
an excluded candidate for review with the applicable ordered reasons rather
than silently dropping it. Zero connectors yields `connector_missing`; absent,
zero, negative or non-finite minimum connector clearance, including a wall,
depth or separation failure, yields `connector_clearance_nonpositive`. An
inspection whose topology diagnostics show anything other than one closed,
manifold, non-degenerate component yields `topology_unsuitable`; fewer than
two parts yields `part_count_invalid`; and any out-of-envelope part yields
`envelope_exceeded`.

Eligibility is exact: a candidate is eligible only when it has two through
eight parts, every part fits the 250 x 250 x 250 mm envelope, it has one
through 14 valid connector proposals, and every connector has strictly
positive finite clearance after the wall, depth and separation checks. An
absent, zero, negative or non-finite minimum connector clearance is an
ineligible candidate with the stable rejection reason
`connector_clearance_nonpositive`; it has no score. Other failed eligibility
checks retain only the closed stable vocabulary above and no score. The only
eligible score is the finite value:
`10000 + round(minimumConnectorClearanceMm * 100) - (partCount * 100) -
round(totalCutFaceAreaMm2 / 10)`. Sort candidates by descending score, then
ascending `candidateId`; never use inverse clearance, an undefined score or a
locale-dependent comparison.

## Steps

- [ ] Implement `plugins/blender/scripts/lib/cut-plan.ts` with strict parsers,
  canonical serializers and validators for `CutPlaneV1`, `FdmPartV1`,
  `ConnectorProposalV1`, `FdmCutCandidateV1` and `FdmCutPlanV1`. Make a
  stable candidate id for its canonical geometry-bound proposal, and make
  selected-plan construction copy only a validated eligible candidate into the
  exact `FdmCutPlanV1` shape. Expected outcome: malformed, stale, ineligible
  and semantically altered selected plans fail with stable error objects before
  any artifact is written.

- [ ] Implement a bounded candidate generator in
  `plugins/blender/scripts/lib/cut-plan.ts` that rejects inspection input above
  5,000,000 triangles, derives only axis-aligned interior planes from
  `FdmInspectionV1.physicalBoundsMm` and the K2 planner envelope, normalizes
  positions to 0.001 mm, orders axes `x`, `y`, `z` and positions ascending,
  and generates at most 24 candidates, six planes, eight parts and 14
  connectors per candidate. Expected outcome: identical valid job, profile and
  inspection inputs produce the same complete candidate list on every
  platform, with no clock, random, locale or model input.

- [ ] Implement deterministic geometric candidate validation in
  `plugins/blender/scripts/lib/cut-plan.ts` that derives proposed parts and
  layouts; applies the exact side-mask half-space semantics and bounds order;
  rejects parts outside the 250 mm planner envelope; calculates cut-face area;
  checks connector wall, depth and separation clearance against the profile
  nozzle constraint; and retains rejected candidates for review with only the
  closed `CandidateRejectionReasonV1` vocabulary rather than dropping them.
  Expected outcome: all requested geometry constraints are explicit in
  candidate data and a candidate cannot hide an invalid cut or connector
  proposal.

- [ ] Implement the exact candidate eligibility and score in
  `plugins/blender/scripts/lib/cut-plan.ts`: two to eight envelope-fitting
  parts, one to 14 valid connectors and strictly positive finite clearance are
  required; otherwise record the applicable ordered stable reasons and omit
  `score`. For every
  eligible candidate calculate only `10000 + round(minimumConnectorClearanceMm
  * 100) - (partCount * 100) - round(totalCutFaceAreaMm2 / 10)`, reject a
  non-finite result, and sort by descending score then ascending candidate id.
  Expected outcome: scoring is total and reproducible with fit, cut area,
  connector clearance and part count visible to reviewers.

- [ ] Implement `plugins/blender/scripts/render-plan.ts` as a read-only CLI
  that accepts validated job, inspection and optional candidate-id inputs;
  validates all maximums and contract fields before rendering; writes
  `fdm-cut-candidates.v1.json` and `fdm-cut-candidates.v1.svg` beneath the
  job's validated output directory; and writes `fdm-cut-plan.v1.json` only
  when the requested id resolves to an eligible candidate. Expected outcome:
  the command never opens an MCP session, imports Blender APIs, calls an
  application payload or alters a `.blend` file.

- [ ] Render the SVG in `render-plan.ts` from canonical candidate data using a
  fixed viewBox, fixed numeric formatting, explicit millimetre labels,
  candidate ids, plane positions, part-envelope outlines, connector proposal
  markers, exact score components and rejection reasons; emit compact canonical
  `FdmCutPlanReportV1` JSON and calculate its paired SVG SHA-256 after final
  bytes are known. Expected outcome: repeated runs yield byte-identical JSON
  and SVG for identical inputs and give a user enough evidence to select a
  candidate without changing Blender.

- [ ] Add `plugins/blender/tests/cut-plan.test.ts` covering canonical candidate
  representation and ids, exact `FdmCutPlanV1` field parsing, plane
  ids/normals, side-mask
  negative/positive semantics, six-value bounds order, connector ids and
  coordinate validation, and fixed ordering. Cover rejection above 5,000,000
  triangles, 24 candidates, six planes, eight parts and 14 connectors; strict
  rejection of unknown or non-finite fields; stale geometry rejection;
  ineligible selection rejection; K2 envelope rejection; connector wall, depth
  and separation failures; absent, zero and non-finite connector-clearance
  rejection; the exact finite score formula; and descending-score/ascending-id
  tie sorting. Define and exercise every value of
  `CandidateRejectionReasonV1`: `topology_unsuitable`, `part_count_invalid`,
  `envelope_exceeded`, `connector_missing`,
  `connector_clearance_nonpositive`, `plane_limit_exceeded`,
  `part_limit_exceeded` and `connector_limit_exceeded`; reject every value
  outside that exact vocabulary, including the legacy
  `connector_clearance`. Expected outcome: all candidate geometry, rejection,
  scoring and selection behavior is deterministic and does not rely on a
  model.

- [ ] Add `plugins/blender/tests/render-plan.test.ts` covering deterministic
  SVG and JSON bytes across repeated executions, report/SVG SHA-256 agreement,
  required review labels, output only under the validated job directory,
  selection of an eligible candidate, rejection of an absent or ineligible id,
  rejection of excess report/candidate limits, closed-vocabulary rejection
  rendering, and proof that rendering performs no Blender/MCP call. Expected
  outcome: the review artifacts are self-consistent, readable and
  side-effect-free for the source scene.

- [ ] Run the focused test files.

  ```sh
  npm test -- plugins/blender/tests/cut-plan.test.ts plugins/blender/tests/render-plan.test.ts
  ```

  Expected outcome: both deterministic cut-plan and render-plan test files
  pass.

- [ ] Run the repository validation and full test suite.

  ```sh
  npm run validate
  ```

  ```sh
  npm test
  ```

  Expected outcome: validation and all tests pass without relaxing an existing
  contract or test.

- [ ] Stage only the four task files and create the task commit.

  ```sh
  git add plugins/blender/scripts/lib/cut-plan.ts plugins/blender/scripts/render-plan.ts plugins/blender/tests/cut-plan.test.ts plugins/blender/tests/render-plan.test.ts
  ```

  ```sh
  git diff --cached --name-only
  ```

  Expected outcome: the staged list contains exactly the four files in this
  task's frontmatter.

  ```sh
  git commit -m "feat(blender): add deterministic FDM cut plans"
  ```

  Expected outcome: one commit contains the complete deterministic planning and
  review-artifact implementation.
