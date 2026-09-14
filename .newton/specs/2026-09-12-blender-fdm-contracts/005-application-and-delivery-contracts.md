---
task: 005
slug: application-and-delivery-contracts
requires: [001, 002, 003, 004]
status: pending
model: gpt-6-astra
effort: xhigh
files:
  - plugins/blender/scripts/lib/fdm-application.ts
  - plugins/blender/scripts/lib/fdm-delivery.ts
  - plugins/blender/tests/fdm-application.test.ts
  - plugins/blender/tests/fdm-delivery.test.ts
---

# Task Fifth — Application and Delivery Contracts

Read `000-overview.md` first.

## Goal

Implement immutable, strictly parsed TypeScript contracts for an approved FDM
cut application and its delivery bundle. Validate declared data, fingerprint
lineage, connector evidence and deterministic publication manifests. This task
does not call MCP, open Blender, inspect or cut a mesh, write STL files, mutate a
`.blend`, operate a slicer or communicate with a printer. Implement only the
four files declared in this task's metadata; keep fixtures local to the two
declared test files.

## Contract and public API

Expose exactly these public functions, without adding factories, publication
functions or public path, connector or coupon helpers:

- `parseFdmCutApplicationV1(value, binding)`
- `parseFdmDeliveryV1(value, binding)`
- `validateConnectorPairV1(value, parts, wallClearanceMmByPinId)`
- `validateCouponClearancesMm(value)`

Both parser bindings are exactly
`{ jobFingerprint: HexSha256, sourceGeometryFingerprint: HexSha256 }`, as
specified in the overview. Do not add application parts, resolved artifacts or
wall-clearance evidence to this binding or change either parser's signature.
Reuse prerequisite types and validation logic for artifact references,
`ConnectorProposalV1`, fingerprints, safe paths, cloning, freezing and
`FdmContractError`. Do not edit prerequisite modules to add convenience APIs.

Every parser rejects unknown keys, invalid nested values, malformed fingerprints
and inconsistent bindings. Failures use the applicable overview-defined error
code and an RFC 6901 JSON Pointer, including the nested array index or field
where appropriate. Successful parses return deeply cloned, deeply frozen data;
parsing must neither mutate nor freeze the caller's original input.

### Cut application

`FdmCutApplicationV1` has exactly `schemaVersion`, `kind`, `artifact`,
`cutPlan`, `geometryFingerprint`, `collectionName`, `outputBlendPath`,
`parts`, `publishedFiles` and `artifactPath`. Its only version/kind
combination is `schemaVersion: 1`, `kind: "fdm-cut-result"`.

`artifact` and `cutPlan` are `FdmJobArtifactRefV1` values whose kinds are
`cut-result` and `cut-plan`, respectively. The cut-plan reference is not an
embedded `FdmCutPlanV1` document with kind `fdm-cut-plan`. Both references
match the parser binding, and `geometryFingerprint` equals its
`sourceGeometryFingerprint`. `artifactPath` equals `artifact.path` and
the mapped cut manifest path.

`collectionName` is exactly `FDM_` followed by the first 12 lowercase
characters of the job fingerprint. Each application part has exactly `id`,
`objectName`, `sideMask` and `connectorIds`, using the overview's part
and connector ID conventions. Validate part IDs and their uniqueness, object
names, binary side masks and connector ID arrays without adding fields to
parts. The parsed `parts` provide the explicit part context for connector
validation.

`publishedFiles` is required and equals exactly the lexicographically sorted
two-path array `[artifactPath, outputBlendPath]`. For the mapped filenames,
`cut-result.v1.blend` sorts before `cut-result.v1.json`. Compare the supplied
array to the expected sorted array; do not silently sort, deduplicate, fill or
otherwise repair invalid input. Reject omissions, additions, duplicates,
reordering, non-string entries and unsafe paths.

### Connector pairs and separate wall-clearance evidence

`validateConnectorPairV1(value, parts, wallClearanceMmByPinId)` validates a
`ConnectorPairV1` with exactly `partA`, `partB` and `pins` against the
supplied parsed application parts. The two part IDs must be distinct and belong
to those parts. `pins` contains exactly two strictly validated
`ConnectorProposalV1` values, with distinct IDs. Each pin connects exactly
the pair's two part IDs, regardless of endpoint order, and its ID must occur in
the application's referenced connector-ID set. Compare references as sets; a
pin referenced by both connected parts is not a duplicate pin definition.

The two pins must have unequal diameters, and their centres must be separated
by at least `2 * max(diameterMm) + 4` mm. Each pin's embed depth must be at
least `max(8, 1.5 * diameterMm)` mm. Reuse finite-number and unit-axis
validation from the proposal contract.

`ConnectorProposalV1.clearanceMm` is radial fit clearance and must be finite
and at least 0.25 mm. It is not wall clearance. The separate
`wallClearanceMmByPinId` input supplies one own numeric entry keyed by each
pair pin's ID. Every required entry must be present, finite and at least
2.4 mm; inherited properties, numeric strings, missing values, NaN and
infinities do not supply evidence. An evidence record covering other pairs may
also contain their IDs, but no unrelated entry can satisfy a missing pair pin.
Neither valid radial clearance nor a valid neighbouring pin supplies missing
wall evidence. Do not synthesize wall evidence from `clearanceMm`, dimensions
or minimum constants, and do not add wall-clearance fields to proposals, pairs,
applications, deliveries or parser bindings.

### Delivery

`FdmDeliveryV1` has exactly `schemaVersion`, `kind`, `artifact`,
`cutResult`, `geometryFingerprint`, `partStlPaths`,
`connectorStlPaths`, `connectorPairs`, `couponClearancesMm`,
`couponStlPath`, `assemblySvgPath`, `guidePath`, `publishedFiles` and
`artifactPath`. Its only version/kind combination is `schemaVersion: 1`,
`kind: "fdm-delivery"`. `artifact` and `cutResult` are artifact
references with kinds `delivery` and `cut-result`, respectively; neither
reference embeds another contract document. Every reference matches the
binding, `geometryFingerprint` equals its `sourceGeometryFingerprint`,
and `artifactPath` equals `artifact.path` and the mapped delivery manifest.
Reject G-code, printer-settings and alternative-delivery fields as unknown keys.

`partStlPaths` and `connectorStlPaths` contain mapped relative path strings;
extract their IDs from the exact filenames below. `connectorPairs` is a
readonly array of `ConnectorPairV1` values. Validate pair structure, endpoint
IDs, proposal values, distinct pin definitions and intrinsic dimensional rules.
Pair endpoints must name declared part STL IDs. The union of pair-pin IDs equals
the connector STL ID set exactly, with no missing, duplicate, unknown or
unreferenced connector STL. Reject repeated pairs, including the same endpoints
in reverse order, and duplicate part or connector paths.

Complete application-to-delivery lineage also requires the part STL IDs to
match the parsed application's part IDs exactly and the pair-pin/connector-STL
IDs to match the connector IDs referenced by its parts exactly. Use the parsed
application and the explicit wall-clearance record to exercise these comparisons
and `validateConnectorPairV1` for every pair in the tests and at the consuming
caller's validation boundary. The two-argument delivery parser has an artifact
reference and fingerprint binding, not the application document or wall
measurements; it must not read artifacts from disk, invent that context, or
claim to have validated absent evidence. Keep these cross-document comparisons
local to the tests/caller rather than adding a public API or persisted fields.

`validateCouponClearancesMm(value)` accepts only the ordered numeric array
`[0.15, 0.25, 0.35]`. Reject non-arrays, non-finite values, numeric strings,
missing values, duplicates, reordering, substitutions and additional values.
`parseFdmDeliveryV1` uses this validator for `couponClearancesMm`. Delivery
contains a single `coupon.stl`, not one STL for each clearance.

`publishedFiles` is required and equals exactly the lexicographically sorted,
unique union of the declared `artifactPath`, `couponStlPath`,
`assemblySvgPath`, `guidePath`, every `partStlPaths` entry and every
`connectorStlPaths` entry. Compute the expected union from all those fields
and compare it with the supplied array. Do not infer it solely from a fixed
file count or accept a correctly sized array containing the wrong file. Reject
missing, additional, duplicate, reordered, non-string or unsafe entries without
normalizing the supplied array. Deduplicating the expected union does not excuse
duplicates in the declared part or connector lists.

## Publication and path rules

Validate mapped paths as relative to the job output directory, within exactly
`jobs/<jobFingerprint>`. Reject absolute paths, traversal, unsafe segments,
backslashes, sibling-prefix escapes, wrong job roots, changed filenames and
paths outside the mapped final directory. No parser accesses the filesystem or
publishes a stage.

- Application `artifactPath` is exactly
  `jobs/<jobFingerprint>/cut/cut-result.v1.json`; `outputBlendPath` is
  exactly `jobs/<jobFingerprint>/cut/cut-result.v1.blend`.
- The application's `publishedFiles` describes those two final paths. Future
  publication renames a newly-created `cut.next` sibling to `cut` through
  the prerequisite artifact-store contract; persisted paths never contain
  `cut.next`.
- Delivery `artifactPath`, `couponStlPath`, `assemblySvgPath` and
  `guidePath` are exactly
  `jobs/<jobFingerprint>/delivery/fdm-delivery.v1.json`,
  `jobs/<jobFingerprint>/delivery/coupon.stl`,
  `jobs/<jobFingerprint>/delivery/assembly.svg` and
  `jobs/<jobFingerprint>/delivery/README.md`.
- Each part path is exactly
  `jobs/<jobFingerprint>/delivery/parts/<part-id>.stl`; each connector path
  is exactly
  `jobs/<jobFingerprint>/delivery/connectors/<connector-id>.stl`. IDs must
  follow the overview's part and connector conventions.
- Delivery `publishedFiles` describes precisely the final manifest, coupon,
  SVG, guide, part STLs and connector STLs declared by the contract. Future
  publication renames a newly-created `delivery.next` sibling to
  `delivery`; persisted paths never contain `delivery.next`.

## Tests and implementation

- [ ] In `fdm-application.test.ts`, import and call the exact public
  `parseFdmCutApplicationV1(value, binding)` and
  `validateConnectorPairV1(value, parts, wallClearanceMmByPinId)` APIs.
  Cover a valid application with exact reference kinds, collection name,
  unchanged fingerprints, final paths and sorted two-entry `publishedFiles`.
  Verify nested values are cloned and frozen and that caller inputs remain
  independent and mutable.
- [ ] Reject unknown application/part/reference keys, wrong schema or kind,
  embedded documents in place of references, wrong reference kinds, malformed
  or mismatched fingerprints, invalid collection names, invalid part data,
  duplicate part IDs and incorrect final paths. Assert relevant
  `FdmContractError` codes and RFC 6901 pointers.
- [ ] Test application `publishedFiles` independently: reject a missing
  field, either omitted required file, duplicates, reversed ordering, an extra
  file, an equally sized wrong-file substitution, a non-array, non-string
  entries and stage/absolute/traversal paths. Verify the valid order explicitly
  places the blend path before the JSON path.
- [ ] Test valid connector pairs at inclusive thresholds: wall clearance 2.4,
  radial clearance 0.25, centre separation `2 * max(diameterMm) + 4`, and
  embed depth `max(8, 1.5 * diameterMm)`. Cover both branches of the embed
  depth rule, reversed endpoints, and a pin referenced by both endpoint parts.
- [ ] Reject unknown/equal part IDs, unreferenced connector IDs, invalid pair
  or proposal keys, fewer/more than two pins, duplicate pin definitions, wrong
  pin endpoints, equal diameters, too-close centres, non-finite coordinates or
  dimensions, invalid axes and insufficient embed depth.
- [ ] Prove radial and wall checks are independent: reject radial clearance
  below 0.25 with sufficient wall evidence, and reject wall evidence below 2.4
  despite sufficient radial clearance. Accept radial 0.25 with wall 2.4. Reject
  an absent evidence record, either missing pin entry, inherited-only entries,
  NaN, both infinities, numeric strings and a record keyed by unrelated pin IDs.
  A valid wall entry for one pin must not hide a failure for the other. Accept
  a shared evidence record covering multiple pairs when both current pins have
  valid evidence.
- [ ] Implement `fdm-application.ts` with the exact application schema,
  fingerprint/reference checks, deep cloning/freezing, collection and mapped
  path validation, exact `publishedFiles`, and the three-argument connector
  validator using independent per-pin wall evidence.
- [ ] In `fdm-delivery.test.ts`, import and call the exact public
  `parseFdmDeliveryV1(value, binding)` and
  `validateCouponClearancesMm(value)` APIs. Cover a valid immutable delivery
  with exact reference kinds, all mapped paths, exact coupon clearances and
  sorted unique `publishedFiles`; prove its inputs remain independent and
  mutable. Use fixtures containing multiple parts and connectors so the
  publication union must include every declared path.
- [ ] Reject unknown delivery/reference/pair/proposal keys, invalid schema or
  kind, wrong reference kinds, malformed or mismatched fingerprints, G-code,
  printer-settings and alternative-delivery fields. Reject incorrect manifest,
  coupon, SVG, guide, part or connector paths, unsafe paths and stage paths.
  Assert relevant error codes and pointers.
- [ ] Reject duplicate part/connector paths, missing or additional connector
  STLs, invalid filename IDs, repeated pairs, duplicate pin definitions across
  pairs, undeclared pair endpoints and intrinsic connector-rule violations.
  With a parsed application fixture, independently compare application part
  and connector ID sets to the delivery sets and validate every pair with the
  actual application parts and explicit wall evidence. Include failures for a
  delivery with different application parts, mismatched referenced connector
  IDs and missing/insufficient wall evidence; do not pass these contexts to
  the delivery parser or assert that its fingerprint-only binding supplies
  them.
- [ ] Test delivery `publishedFiles` independently: reject a missing field,
  omissions from each of the manifest/coupon/SVG/guide/part/connector categories,
  extra files, duplicates, reordering, same-length substitutions, non-arrays,
  non-string entries and unsafe paths. Assert equality with the sorted unique
  union derived from every declared path and reject duplicate source-list
  entries even if the union itself is correct.
- [ ] Test `validateCouponClearancesMm` directly and through the delivery
  parser. Accept only `[0.15, 0.25, 0.35]`; reject non-arrays, numeric
  strings, NaN, infinities, missing values, duplicates, reordered values,
  substitutions and additional values.
- [ ] Implement `fdm-delivery.ts` with the exact delivery schema,
  cloning/freezing, reference and fingerprint lineage, mapped paths,
  intrinsic connector and STL set consistency, exact `publishedFiles` and
  the exact coupon validator. Do not fabricate wall evidence or expand the
  parser binding to invoke checks requiring unavailable application context.

## Verification

Use direct Node commands only; do not introduce package-manager or wrapper
commands.

- [ ] Run `node --test plugins/blender/tests/fdm-application.test.ts` and
  confirm every application and connector contract test passes.
- [ ] Run `node --test plugins/blender/tests/fdm-delivery.test.ts` and confirm
  every delivery contract test passes.
- [ ] Run `node scripts/validate-marketplaces.ts` and confirm validation
  succeeds.
- [ ] Run `node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/*/tests/*.test.ts`
  and confirm the complete suite succeeds.

## Commit

- [ ] After verification and the applicable global review hooks, stage only
  the four implementation/test files declared in this task's metadata. Check
  the staged changes for whitespace errors and confirm that the staged file
  set matches those four paths exactly, preserving unrelated changes.
- [ ] Commit with message
  `feat(blender): add FDM application and delivery contracts`.
