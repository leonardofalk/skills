---
task: 7
slug: controlled-cut-application
requires: [1, 4, 6]
status: pending
model: gpt-6-astra
effort: xhigh
files:
  - plugins/blender/scripts/lib/apply-payload.ts
  - plugins/blender/scripts/apply-cut.ts
  - plugins/blender/tests/apply-payload.test.ts
  - plugins/blender/tests/apply-cut.test.ts
---

# Task Seventh — Controlled Cut Application

Read `000-overview.md` first.

## Goal

Apply one explicitly approved `FdmCutPlanV1` only through a fixed Blender
payload. The payload must re-fingerprint the live source mesh before it
duplicates anything; the command must preserve the source scene and publish a
complete cut result atomically.

## Interfaces

### Consumed

- Task 001: parse `FdmJobV1`, calculate `fingerprintFdmJobV1(job)`, validate
  paths, use the configured bridge/doctor/session contracts, and retain the
  existing strict `execute_blender_code` capability and `{ code: string }`
  request validation. `FdmJobV1` has a snapshot fingerprint only: it is never
  a source-geometry fingerprint.
- Task 004: consume the already-published mesh-export artifact only through
  `plan.meshExport: FdmJobArtifactRefV1`. Require `kind: "mesh-export"`, the
  job fingerprint, and its `sourceGeometryFingerprint`; do not import or call
  a task-004 API, re-export the mesh, or make any second export request.
- Task 006: parse the complete named `FdmCutPlanV1`, including its mesh-export
  and inspection references, planes, parts, and connector proposals. Require
  every reference to bind the same job and source geometry fingerprint. The
  source geometry expected by application is exactly
  `plan.meshExport.sourceGeometryFingerprint`.

### Produced

- `apply-payload.ts` owns `buildApplyCutPayloadV1(job, plan, staging)` and the
  strict parser for its fixed Blender response. It returns the sole
  `{ code: string }` request that `apply-cut.ts` may dispatch.
- `apply-cut.ts` owns strict parsing, canonical serialization, and publication
  of `FdmCutApplicationV1` and `FdmCutApplyFailureV1`. Task 008 may consume
  only a successfully parsed and published `FdmCutApplicationV1`.

## Required contracts

Define and parse `FdmCutApplicationV1` exactly as:

```ts
{
  schemaVersion: 1,
  kind: "fdm-cut-result",
  artifact: FdmJobArtifactRefV1,
  cutPlan: FdmJobArtifactRefV1,
  geometryFingerprint: HexSha256,
  collectionName: string,
  outputBlendPath: string,
  parts: readonly {
    id: string,
    objectName: string,
    sideMask: string,
    connectorIds: readonly string[]
  }[],
  artifactPath: string
}
```

Require `artifact.kind === "cut-result"`, `cutPlan.kind === "cut-plan"`, and
both references plus `geometryFingerprint` to bind the parsed job fingerprint
and `plan.meshExport.sourceGeometryFingerprint`. Require the expected
deterministic `FDM_<jobFingerprint-prefix>` collection name, exactly the
declared part ids and side masks, and connector ids that are declared by the
plan and associated with their declared parts. Reject unknown keys, duplicate
or omitted parts/connectors, non-final artifact paths, and any source-path or
source-object collision.

Define and parse `FdmCutApplyFailureV1` exactly as:

```ts
{
  schemaVersion: 1,
  stage: "preflight" | "fingerprint" | "apply" | "verify" | "publish",
  code:
    | "approval_missing"
    | "plan_invalid"
    | "fingerprint_mismatch"
    | "artifact_conflict"
    | "payload_invalid"
    | "apply_failed"
    | "cut_verification_failed"
}
```

It carries no raw Blender response, profile value, source path, child-process
output, or arbitrary payload text. Parse it as an exact object and map every
command failure to one allowed stage/code pair before returning it.

## Steps

- [ ] Create `plugins/blender/scripts/lib/apply-payload.ts`. Its input boundary
  accepts only already-parsed `FdmJobV1`, complete `FdmCutPlanV1`, the derived
  expected geometry fingerprint from `plan.meshExport.sourceGeometryFingerprint`,
  and the resolved `cut.next/cut-result.v1.blend` path. Do not accept Python,
  selectors, collection names, source paths, unvalidated geometry, or an
  arbitrary output path from callers.
- [ ] Build one versioned, static `execute_blender_code` payload. Before it
  creates a collection, duplicates mesh data, adds connectors, or saves a
  file, it must evaluate the named source mesh in `matrix_world` space and
  recompute the exact `FdmMeshExportV1` fingerprint algorithm: little-endian
  float32 triangle records, cyclic rotation to the least 12-byte-first vertex
  order without reversing winding, lexicographic record sort, little-endian
  uint32 count prefix, then SHA-256. Reject any mismatch against
  `plan.meshExport.sourceGeometryFingerprint` at the `fingerprint` stage.
- [ ] After that comparison succeeds, make the payload duplicate only the
  target and its mesh data into the deterministic `FDM_<jobFingerprint-prefix>`
  collection, perform only declared planes and validated keyed connector
  proposals on those duplicates, and save only to the supplied staging blend
  path. It must never mutate, delete, rename, reparent, reuse, or save over
  the selected source object or the currently open source blend.
- [ ] Give the payload a strict, versioned response parser containing only the
  recomputed geometry fingerprint, deterministic collection name, generated
  part identities/side masks/connector ids, and the staging blend path. Reject
  extra fields and return no raw `bpy` exception or bridge output. On a failure
  after it created the new collection, remove only the collection it created;
  it must leave source data intact.
- [ ] Create `plugins/blender/scripts/apply-cut.ts` with exactly:

  ```sh
  node plugins/blender/scripts/apply-cut.ts --job <path> --plan <path> --approve <candidate-id>
  ```

  Parse the job and plan strictly, reject a missing/malformed/mismatched
  approval before bridge use, require `fingerprintFdmJobV1(job)` to equal every
  plan artifact job binding, and derive the expected geometry only from
  `plan.meshExport.sourceGeometryFingerprint`. Validate that the inspection
  reference has the same job/source-geometry binding. Do not invoke task 004,
  create an export artifact, or compare against a geometry field on `FdmJobV1`.
- [ ] Resolve the only publication paths as
  `jobs/<jobFingerprint>/cut.next/cut-result.v1.blend` and
  `jobs/<jobFingerprint>/cut.next/cut-result.v1.json`, with final paths under
  `jobs/<jobFingerprint>/cut/`. Treat either pre-existing `cut.next` or `cut`
  directory as `artifact_conflict`; never overwrite or remove one. Check this
  before creating staging, create `cut.next` only for this attempt, and never
  expose a final cut artifact until publication succeeds.
- [ ] Use the existing bridge doctor/session/capability validation directly,
  then dispatch exactly one request from `buildApplyCutPayloadV1`. There is no
  task-004 API call and no second mesh export. Strictly parse the payload
  response and re-check its recomputed fingerprint against the plan's
  mesh-export reference before treating any duplicated data as valid.
- [ ] Construct and strictly parse `FdmCutApplicationV1` with a `cut-result`
  artifact reference and a `cut-plan` reference derived from the validated
  plan artifact. Canonically write it to `cut.next/cut-result.v1.json` only
  after the staged blend and returned parts have passed every contract check.
  Atomically rename `cut.next` to `cut`; the result's `artifactPath` and
  `outputBlendPath` must name the final `cut/` files. A failed apply,
  verification, or publish must not create a final directory and must return
  only `FdmCutApplyFailureV1`.
- [ ] Create `plugins/blender/tests/apply-payload.test.ts`. Cover deterministic
  static request construction, `{ code: string }` shape, allowed-field
  projection, source preservation guards, static in-payload geometry
  recomputation before duplication, the exact fingerprint algorithm fixtures,
  deterministic collection naming, staging-only blend path, strict response
  parsing, rollback of only a newly created collection, and rejection of
  arbitrary `bpy` text, extra keys, unknown parts, invalid connectors,
  source-targeting, source-blend outputs, malformed fingerprints, and raw
  failure detail.
- [ ] Create `plugins/blender/tests/apply-cut.test.ts` with a deterministic fake
  stdio bridge. Prove command order: parse/approval and plan binding checks,
  artifact-conflict check, doctor/capability validation, one fixed apply
  request, response fingerprint verification, staged result write, and atomic
  `cut.next` to `cut` rename. Assert that no controlled export request or
  task-004 API invocation occurs.
- [ ] Add CLI cases for missing or mismatched approval, malformed plan refs,
  a source-geometry mismatch returned by the static payload, missing bridge
  capability, malformed or over-specified payload response, source-path
  collision, existing staging/final directory, failed staged blend validation,
  failed rename, and successful final paths. Assert each failure has exactly
  `FdmCutApplyFailureV1`'s allowed stage/code fields and never publishes
  `cut/`.
- [ ] Add a successful fake-bridge case asserting that the exact single static
  request is used, the original source identity and source blend remain
  unchanged, `FDM_<jobFingerprint-prefix>` contains only declared duplicate
  parts/connectors, and final `cut/cut-result.v1.blend` plus a strict
  `cut/cut-result.v1.json` are present for task 008.
- [ ] Run `node --test plugins/blender/tests/apply-payload.test.ts`.
- [ ] Run `node --test plugins/blender/tests/apply-cut.test.ts`.
- [ ] Run `npm run validate`.
- [ ] Run `git diff --check` and `git diff -- .newton/specs/2026-09-11-blender-fdm-print-prep/007-controlled-cut-application.md`.
- [ ] Stage the implementation with `git add plugins/blender/scripts/lib/apply-payload.ts plugins/blender/scripts/apply-cut.ts plugins/blender/tests/apply-payload.test.ts plugins/blender/tests/apply-cut.test.ts && git diff --cached --name-only`; the staged list must contain exactly those four files.
- [ ] Commit with `git commit -m "feat(blender): apply approved FDM cuts safely"`; the commit contains exactly the four listed implementation files.
