---
task: 8
slug: connectors-and-delivery
requires: [1, 2, 5, 7]
status: pending
model: gpt-6-astra
effort: high
files:
  - plugins/blender/scripts/lib/connectors.ts
  - plugins/blender/scripts/export-delivery.ts
  - plugins/blender/tests/connectors.test.ts
  - plugins/blender/tests/export-delivery.test.ts
---

# Task Eighth — Connectors and Delivery

Read `000-overview.md` first.

## Goal

Deterministically validate and export keyed connector geometry, a three-fit
tolerance coupon, and a complete beginner-readable FDM delivery from the
copied cut parts. A failed component, watertightness, winding, K2-envelope, or
connector-pairing check must prevent every delivery artifact from being
written. The command exports millimetre STLs and reports only; it never writes
G-code, launches a print, transfers files to a printer, or controls printer
state.

## Interfaces

### Consumed

- **Task 001 — `FdmJobV1`:** consume its strict canonical job, including the
  explicit K2 profile name, `targetHeightMm`, source-snapshot artifact path and
  fingerprint, job identity, and validated output directory. Reject a delivery
  request whose copied-cut provenance does not bind to this job and geometry
  fingerprint.
- **Task 002 — `CrealityK2FdmProfileV1`:** consume the immutable standard-K2
  profile, especially its conservative `250 × 250 × 250 mm` planner envelope,
  `0.4 mm` nozzle, `1.75 mm` filament, and PLA beginner defaults. Do not accept
  K2 Plus or K2 Pro values through this delivery path.
- **Task 005 — `FdmInspectionV1`:** consume the deterministic geometry
  fingerprint plus component, edge-incidence/watertightness, winding,
  degenerate-triangle, physical-bounds, and envelope diagnostics. Use it as
  provenance and independently apply the required per-generated-part delivery
  gates before export.
- **Task 007 — approved `FdmCutPlanV1` application result:** consume only the
  new `FDM_<job-id>` collection of copied cut mesh parts, its saved new
  `.blend`, declared part identifiers, and labelled connector-pair metadata
  produced by the fixed application payload. The selected source object and
  its original `.blend` are never delivery targets.

### Produced

- `connectors.ts` provides deterministic connector validation and coupon
  specification for the fixed application/delivery boundary: keyed pair IDs,
  unequal non-rotating mating geometry, validated wall/depth/separation
  evidence, and the `0.15`, `0.25`, and `0.35 mm` radial-clearance variants.
- `export-delivery.ts` produces a validated delivery directory containing one
  oriented binary STL in millimetres per printable copied part, a separate
  connector STL set, the three-clearance coupon STL, assembly SVG,
  `fdm-delivery.v1.json`, and a beginner-readable Markdown assembly and
  slicing guide. Its structured result and those named artifacts are the
  delivery boundary consumed by Task 009's `blender:fdm-apply` orchestration.

## Steps

- [ ] Add `plugins/blender/scripts/lib/connectors.ts` with strict TypeScript
  types and deterministic canonicalization for connector candidates, paired
  labels, wall/depth/separation measurements, keyed mating dimensions, and
  clearance-coupon variants; reject unknown keys, non-finite values, duplicate
  labels, and ambiguous pair ownership.

- [ ] Implement a deterministic keyed-pair validator in
  `connectors.ts` that accepts a connector only after its declared local wall,
  engagement depth, and separation from every other connector have passed;
  require unequal key dimensions and an asymmetric feature that makes every
  non-zero rotational mating transform invalid.

- [ ] Implement the clearance-coupon specification in `connectors.ts` using
  the validated connector shape with exactly `0.15`, `0.25`, and `0.35` mm
  radial clearances, stable fit labels, and millimetre dimensions; return no
  coupon geometry when the source connector pair is invalid.

- [ ] Add `plugins/blender/tests/connectors.test.ts` with deterministic
  fixtures that prove stable canonical output for equivalent input ordering;
  prove that valid unequal asymmetric pairs pass; and prove that equal,
  rotationally mateable, shallow, thin-walled, too-close, duplicate-labelled,
  and non-finite candidates fail before connector or coupon output exists.

- [ ] Add coupon assertions to `plugins/blender/tests/connectors.test.ts` that
  require exactly the three radial-clearance levels `0.15`, `0.25`, and
  `0.35` mm, preserve millimetre dimensions, and reject a coupon request when
  its keyed source pair has failed validation.

- [ ] Add `plugins/blender/scripts/export-delivery.ts` as a CLI that accepts
  only a canonical `FdmJobV1` and Task 007's copied-cut application result,
  verifies their job and geometry-fingerprint provenance, and reads only the
  generated `FDM_<job-id>` parts through a fixed, validated Blender payload.

- [ ] Make `export-delivery.ts` deterministically inspect every generated part
  and reject the whole operation if any part has other than one connected
  closed mesh, has invalid edge incidence or inconsistent winding, contains
  degenerate triangles, or exceeds the `CrealityK2FdmProfileV1` `250 × 250 ×
  250 mm` planner envelope.

- [ ] Make `export-delivery.ts` reject any declared connector that does not
  belong to exactly one labelled mate and validate every declared pair with
  `connectors.ts` before generating artifacts.

- [ ] Make `export-delivery.ts` export every printable copied part as an
  oriented binary STL in millimetres after all delivery gates pass.

- [ ] Make `export-delivery.ts` write a separate keyed connector STL set and
  the validated three-clearance coupon STL after all delivery gates pass.

- [ ] Make `export-delivery.ts` construct the assembly SVG, deterministic
  `fdm-delivery.v1.json`, and beginner-readable Markdown guide from the same
  validated part and pair records. Include part IDs, connector pair labels,
  STL filenames, dimensions, selected K2/PLA/0.4 mm defaults, coupon fit
  instructions, and the required instruction to inspect STLs, supports, and
  slicing in Creality Print before a small test part and the full model.

- [ ] Make `export-delivery.ts` stage all output in a job-scoped temporary
  location and atomically publish the complete delivery directory only after
  every validation and write succeeds; remove staged output on failure so no
  partial STL, coupon, report, or guide remains.

- [ ] Add `plugins/blender/tests/export-delivery.test.ts` using the existing
  deterministic fake stdio MCP bridge to prove the fixed payload and command
  ordering, successful millimetre STL/connector/coupon/report output, stable
  `fdm-delivery.v1.json`, and preservation of the selected source object and
  source `.blend`.

- [ ] Add rejection and rollback cases to
  `plugins/blender/tests/export-delivery.test.ts` for stale job or geometry
  provenance, multiple components, open or non-manifold meshes, inconsistent
  winding, degenerate triangles, oversized bounds, missing or mismatched
  connector pair labels, rotational or equal keys, failed wall/depth/separation
  checks, and an artifact-write failure; each case must leave no delivery
  directory or partial files.

- [ ] Run `npm test -- plugins/blender/tests/connectors.test.ts
  plugins/blender/tests/export-delivery.test.ts`; expect both new test files to
  pass with deterministic artifact names, byte-stable reports, and no external
  Blender, slicer, or printer requirement.

- [ ] Run `npm run validate && npm test`; expect the repository validation and
  full test suite to pass.

- [ ] Run `git add plugins/blender/scripts/lib/connectors.ts
  plugins/blender/scripts/export-delivery.ts
  plugins/blender/tests/connectors.test.ts
  plugins/blender/tests/export-delivery.test.ts && git commit -m "feat(blender): export FDM connector delivery"`; expect the commit to stage exactly the four files listed in this task.
