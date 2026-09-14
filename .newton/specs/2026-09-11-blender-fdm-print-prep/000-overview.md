---
plan: blender-fdm-print-prep
created: 2026-09-11
status: approved
tasks: 9
prerequisites:
  - 2026-09-08-blender-mcp-foundation
---

# Blender Plugin — Preparação FDM para Creality K2

## Goal

Expand `plugins/blender/` with a deterministic FDM-preparation workflow for a
user of the standard Creality K2. The workflow will export a selected Blender
mesh without changing its source, inspect its printability at a requested
physical size, generate reviewable cut candidates and a 2D plan, and only then
apply an explicitly approved cut plan to copies. The final deterministic
delivery will contain separate printable STLs, keyed connectors, a tolerance
coupon, a machine-readable assembly report, and a Blender file containing both
the preserved source and the generated parts.

The model interprets the user's intent, identifies the target and explains
candidate plans. TypeScript commands own all profile parsing, geometry and
artifact validation, candidate scoring, cut-plan validation, path conversion,
fixed Blender payload generation, connector sizing, and delivery checks.

## Non-goals

- No G-code, print launch, network transfer, slicer control, firmware changes,
  or alteration of the Creality K2 configuration.
- No arbitrary `bpy` submitted or composed by a model. Every Blender edit path
  must use a static payload builder whose only variable values are validated
  job and cut-plan fields.
- No automatic approval or application of an aesthetic cut choice. Applying a
  plan requires the user to approve a named `FdmCutPlanV1` candidate after
  reviewing its generated SVG and report.
- No in-place replacement, deletion, renaming, or saving over the selected
  source object or its existing `.blend` file.
- No promise that a watertight mesh is printable without slicer preview, a
  tolerance-coupon test, and material-appropriate supports.
- No support for K2 Plus or K2 Pro profiles in this plan. The generic profile
  extension point is retained for later work, but v1 targets the standard K2.

## Entry state

`2026-09-08-blender-mcp-foundation` is done. It supplies the `blender`
plugin's validated bridge profile, stdio JSON-RPC session, `doctor` evidence
and `scene-snapshot.v1.json` metadata. A snapshot deliberately lacks raw
geometry; this plan adds a controlled mesh-export contract rather than
expanding the existing inspection skill into an unbounded Blender executor.

The FDM commands consume the existing `loadBridgeProfile`, `openMcpSession`,
`McpSessionV1`, `requireTools`, `readToolPayload`, `captureSceneSnapshot`,
`SceneSnapshotV1`, `fingerprintSnapshotSource` and `DoctorReportV1` contracts.
They may extend `tool-contracts.ts` only to validate the specific
`execute_blender_code` capability and response shape required by their static
payloads; they must not weaken the current doctor or snapshot requirements.

The standard Creality K2 is an FFF printer with a 260 × 260 × 260 mm build
volume, 1.75 mm filament, a 0.4 mm nozzle, maximum nozzle temperature of
300 °C, a 100 °C heated bed, PEI spring-steel plate, automatic levelling, and
Creality Print 6.0 or later in its manual. It is distinct from the 300 mm K2
Pro and the 350 mm K2 Plus. The v1 profile uses PLA and the installed 0.4 mm
nozzle as beginner defaults; the source-derived job must state a target height
explicitly. The current diorama use case is 400 mm high.

## Delegated interview decisions

The user identifies as a basic FDM user, supplied the printer model, requested
deterministic execution for every deterministic operation, and authorized the
recommended design plus automatic overview approval. The following decisions
therefore replace further interactive questions for this plan:

| Topic | Decision | Rationale |
| --- | --- | --- |
| Printer scope | Built-in immutable `CrealityK2FdmProfileV1`; later profiles remain possible through the same schema. | The standard K2's official physical limits are known, while embedding Plus or Pro values would make plans unsafe. |
| Default material | PLA with 0.4 mm nozzle and 1.75 mm filament; all final slicing choices remain in Creality Print. | It is the least demanding supported material for a beginner figure workflow. |
| Printable envelope | 250 × 250 × 250 mm, inside the manufacturer's 260 mm cube. | A 5 mm perimeter allowance gives a conservative layout margin for adhesion and handling; it is a planner constraint, not a claim about the machine's hard limit. |
| Physical scale | `targetHeightMm` is mandatory in `FdmJobV1`; the skill may use an already explicit conversational height, such as 400 mm, but never guesses it. | Cut count, connector size and build-volume feasibility depend on scale. |
| Geometry access | Static Blender payloads export only the selected mesh and report a geometry fingerprint. | It prevents model-authored arbitrary Blender code and rejects a stale cut plan before edits. |
| Cut selection | Scripts produce and score geometric candidates; the model may present their visual/semantic trade-offs; the user selects a candidate before application. | Aesthetics and hidden contact interpretation are not fully deterministic, while geometry application is. |
| Source preservation | All cutting occurs on duplicated mesh data in a new, named collection and is saved to a new output `.blend`. | The source stays recoverable and verifiable. |
| Connectors | Scripts generate non-rotating, unequal keyed pins only where deterministic wall, depth and separation checks pass; a 0.15/0.25/0.35 mm radial-clearance coupon accompanies the delivery. | The coupon gives the user evidence to choose fit before a long print. |
| Delivery | STLs in millimetres, a separate connector STL set, an assembly SVG/JSON/Markdown report and an output `.blend`; no G-code or 3MF slicing profile. | The user can inspect and slice each part in Creality Print without hidden printer-state changes. |
| Plan lifecycle | No plan-specific hooks, custom executors or model/effort overrides beyond the task hints below. The repository's global review hooks remain active. | Existing test and review gates already protect planning and implementation. |

## Contracts

### `CrealityK2FdmProfileV1`

`scripts/lib/k2-profile.ts` owns an immutable standard-K2 profile. It records
the official 260 mm build cube separately from the conservative 250 mm
planner envelope, 0.4 mm nozzle, 1.75 mm filament, PLA defaults and source
citations. It rejects any request that names Plus or Pro as this profile.

### `FdmJobV1`

`scripts/lib/fdm-contract.ts` owns strict parsing and canonicalization of a
job. It contains an explicit profile name, a valid `scene-snapshot.v1.json`
artifact path and fingerprint, one unambiguous mesh object name, requested
`targetHeightMm`, a WSL-visible output directory, and only named options. It
rejects unknown keys, stale or malformed inputs, non-finite dimensions and
unvalidated paths. It has exactly `{ schemaVersion: 1, profileName:
"creality-k2", sourceSnapshot: { path, fingerprint }, objectName,
targetHeightMm, verticalAxis, outputDirectory }`. `verticalAxis` is restricted
to `X`, `Y` or `Z`; the beginner-facing skill may default that field to
Blender's conventional `Z` only when the user has not specified another
orientation. `fingerprintFdmJobV1(job)` is the lowercase SHA-256 hash of the
canonical job excluding any derived field and is the only job-directory name.
It is the sole input accepted by geometry, planning and application commands.

`FdmJobArtifactRefV1` is exactly `{ schemaVersion: 1, kind: ArtifactKindV1,
jobFingerprint: HexSha256, sourceGeometryFingerprint: HexSha256, path: string
}`. `ArtifactKindV1` is exactly one of `"mesh-export"`, `"inspection"`,
`"cut-plan"`, `"cut-result"` or `"delivery"`; `HexSha256` is exactly 64
lowercase hexadecimal characters. Its `jobFingerprint` comes from
`fingerprintFdmJobV1`; its `sourceGeometryFingerprint` is only available after
the mesh export and is then copied unchanged by all later artifacts.
`FdmContractError` always has one code from `job_invalid`,
`artifact_ref_invalid`, `snapshot_invalid`, `fingerprint_invalid`,
`profile_mismatch`, `path_invalid` or `artifact_conflict`, and a JSON Pointer
field path (for example `/targetHeightMm` or `/kind`). A valid
`SceneSnapshotV1` delegates its source fingerprint to
`fingerprintSnapshotSource`; this plan only checks the resulting lower-case
SHA-256 representation and equality at artifact boundaries.

### `FdmMeshExportV1`

`export-mesh.ts` first proves the configured bridge with `doctor`, validates
the selected object against the supplied snapshot, then calls only the fixed
`execute_blender_code` payload generated by `export-payload.ts`. That payload
duplicates no scene objects and exports the selected evaluated mesh to a
versioned binary STL plus JSON manifest under the resolved output directory.
The MCP tool request is exactly `{ code: string }`. Its static payload returns
exactly `{ schemaVersion: 1, kind: "fdm-mesh-export", objectName: string,
geometryFingerprint: HexSha256, stagingDirectory: string, stagedStlPath:
string, stagedManifestPath: string }`; any other tool payload is rejected.

The payload uses evaluated vertex coordinates transformed by the object's
`matrix_world`; `verticalAxis` chooses the one world axis used to calculate
height. `scaleToMillimeters` equals `targetHeightMm / worldHeightOnVerticalAxis`.
It applies that scalar to every world-coordinate vertex for exported STL
coordinates. Source and physical bounds are always `[minX, minY, minZ,
maxX, maxY, maxZ]` in respectively source-world units and millimetres.
`geometryFingerprint` hashes canonical world-coordinate triangle records and
is independent of an STL header. The final `FdmMeshExportV1` also carries the
SHA-256 of the complete STL byte stream, which detects a changed header.

Each export writes only under `jobs/<jobFingerprint>/mesh.next/`, then atomically
renames that directory to `jobs/<jobFingerprint>/mesh/`; final filenames are
exactly `mesh-export.v1.stl` and `mesh-export.v1.json`. A pre-existing final
directory is an `artifact_conflict`, never overwritten or deleted. The manifest
includes schema version, artifact reference, snapshot fingerprint, object name,
vertical axis, source and physical bounds, target height, scale, triangle count,
geometry fingerprint, byte length and STL byte hash. It rejects unavailable
`execute_blender_code`, mismatched outputs or non-K2-visible paths without
publishing a partial artifact.

`FdmMeshExportV1` is exactly `{ schemaVersion: 1, kind: "fdm-mesh-export",
artifact: FdmJobArtifactRefV1, snapshotFingerprint: HexSha256, objectName:
string, verticalAxis: "X" | "Y" | "Z", targetHeightMm: number,
scaleToMillimeters: number, sourceBounds: Bounds6, physicalBoundsMm: Bounds6,
triangleCount: number, geometryFingerprint: HexSha256, stl: { path: string,
byteLength: number, sha256: HexSha256 }, manifestPath: string }`, where
`Bounds6` is `[minX, minY, minZ, maxX, maxY, maxZ]`.

To calculate `geometryFingerprint`, each emitted STL triangle is represented by
its three vertices as nine IEEE-754 little-endian float32 values; omit the STL
normal, rotate its three vertex groups cyclically to the lexicographically
smallest 12-byte-first representation without reversing winding, sort all
36-byte records lexicographically, prefix their count as an unsigned
little-endian 32-bit integer, and SHA-256 the result. The complete STL byte
hash is separately SHA-256 over all emitted bytes, including the 80-byte
header. Both the static Blender payload and TypeScript parser implement this
same algorithm.

`FdmExportFailureV1` is exactly `{ schemaVersion: 1, stage:
"preflight" | "bridge" | "export" | "verify" | "publish", code:
FdmExportFailureCode }`, where `FdmExportFailureCode` is one of
`"snapshot_invalid"`, `"profile_mismatch"`, `"artifact_conflict"`,
`"bridge_unavailable"`, `"tool_missing"`, `"export_payload_invalid"`,
`"export_result_invalid"`, `"staging_invalid"` or
`"export_verification_failed"`. It carries no raw child-process output,
profile value, arbitrary Blender response or filesystem path.

### `FdmInspectionV1` and `FdmCutPlanV1`

`inspect-mesh.ts` parses the exported binary STL without a model, reports
components, edge incidence, bounds, degenerate triangles and printer-envelope
fit at the requested height. It verifies both the STL byte hash and canonical
geometry fingerprint before producing `FdmInspectionV1`; it does not generate
or score cut candidates.

`FdmInspectionV1` is exactly `{ schemaVersion: 1, kind: "fdm-inspection",
artifact: FdmJobArtifactRefV1, meshExport: FdmJobArtifactRefV1,
geometryFingerprint: HexSha256, physicalBoundsMm: Bounds6, triangleCount:
number, components: number, boundaryEdgeCount: number, nonManifoldEdgeCount:
number, degenerateTriangleCount: number, envelopeMm: [number, number, number],
fitsEnvelope: boolean, artifactPath: string }`. `artifact.kind` is
`"inspection"`; `meshExport.kind` is `"mesh-export"`; both references bind
the same job and source geometry fingerprint. Inspection reads the already
physical-scale STL, recomputes the exact geometry algorithm defined for
`FdmMeshExportV1`, recomputes its full byte hash, and compares its parsed
physical bounds and triangle count with the export manifest. Source bounds,
axis and scale are copied only as validated export-manifest evidence; no
inspection code assumes Blender `Z` or re-scales vertices.

`cut-plan.ts` consumes only `FdmInspectionV1` and generates bounded candidate
cut planes and part layouts. It scores them deterministically for K2 envelope
fit, cut-face area, connector clearance and part count, and records why a
candidate is rejected. `render-plan.ts` renders those candidates to a
deterministic SVG and compact JSON report. A model may explain the SVG and
identify visual trade-offs but can only select a candidate id into
`FdmCutPlanV1`; all plane directions, positions, part identifiers and
connector proposals are validated by script. The plan binds the exact geometry
fingerprint and cannot be applied to a changed mesh.

`FdmCutPlanV1` has exactly `schemaVersion: 1`, `kind: "fdm-cut-plan"`,
`candidateId`, `meshExport: FdmJobArtifactRefV1`,
`inspection: FdmJobArtifactRefV1`, `cutPlanes`, `parts`, `connectorProposals`
and `score`. Every artifact reference must bind the same job and geometry
fingerprint. A cut plane is exactly `{ id, normal, offsetMm }`, where `id` is
`plane-01` through `plane-06`, `normal` is a finite, unit-length `[x, y, z]`
vector canonically oriented so its first non-zero component is positive, and
`offsetMm` is finite in physical world coordinates. Planes are ordered by id.

A part is exactly `{ id, sideMask, boundsMm }`: `id` is `part-01` through
`part-08`; `sideMask` is a `0`/`1` string with one character per ordered plane,
where `0` means the negative half-space and `1` the positive half-space; and
`boundsMm` uses the six-value bounds order. A connector proposal is exactly
`{ id, partA, partB, centerMm, axis, diameterMm, embedDepthMm }`: ids are
`connector-01` through `connector-14`, `partA` and `partB` must be distinct
declared parts, `centerMm` is finite `[x, y, z]`, `axis` is a finite
unit-length vector, and diameter/depth are positive finite millimetre values.
The application creates separate keyed pins from those fields; different
connectors between the same pair of parts must have unequal diameters.

The generator accepts no more than 5,000,000 triangles from a valid inspection,
generates at most 24 candidates, six planes, eight parts and 14 connectors per
candidate. A candidate is eligible only if it has two to eight parts, every
part fits the 250 mm envelope, it has one to 14 valid connector proposals and
each has strictly positive finite clearance. Ineligible candidates carry a
stable rejection reason and no score. An eligible score is exactly
`10000 + round(minimumConnectorClearanceMm * 100) - (partCount * 100) -
round(totalCutFaceAreaMm2 / 10)`. Candidates sort by descending score, then
ascending candidate id. This avoids inverse, undefined or non-finite scores;
zero or unavailable connector clearance rejects rather than receives a score.
The closed candidate-rejection vocabulary is exactly `"topology_unsuitable"`,
`"part_count_invalid"`, `"envelope_exceeded"`, `"connector_missing"`,
`"connector_clearance_nonpositive"`, `"plane_limit_exceeded"`,
`"part_limit_exceeded"` and `"connector_limit_exceeded"`.

### Application and delivery

`apply-cut.ts` accepts an approved `FdmCutPlanV1` only through an explicit
command flag. It does not invoke a second export. Its static Blender payload
first evaluates the named source mesh in `matrix_world` space and recomputes the
exact geometry-fingerprint algorithm bound by the plan; it rejects a mismatch
before duplicating any data. Only then does it duplicate the target into a
`FDM_<jobFingerprint-prefix>` collection, apply declared cuts and add only
validated connector geometry. It saves a new `.blend` at the resolved output
path and never replaces the open source file.

The command invocation is exactly `node plugins/blender/scripts/apply-cut.ts
--job <path> --plan <path> --approve <candidate-id>`. It requires the parsed
job and plan to bind the same `jobFingerprint` and geometry fingerprint. The
result is exactly `{ schemaVersion: 1, kind: "fdm-cut-result", artifact:
FdmJobArtifactRefV1, cutPlan: FdmJobArtifactRefV1, geometryFingerprint:
HexSha256, collectionName: string, outputBlendPath: string, parts:
readonly { id: string, objectName: string, sideMask: string,
connectorIds: readonly string[] }[], artifactPath: string }`; `artifact.kind`
is `"cut-result"` and `cutPlan.kind` is `"cut-plan"`. It publishes only by
renaming `jobs/<jobFingerprint>/cut.next/` to `jobs/<jobFingerprint>/cut/`,
whose exact final files are `cut-result.v1.json` and `cut-result.v1.blend`.
Existing final or staging directories are conflicts and are never overwritten.

`FdmCutApplyFailureV1` is exactly `{ schemaVersion: 1, stage:
"preflight" | "fingerprint" | "apply" | "verify" | "publish", code:
"approval_missing" | "plan_invalid" | "fingerprint_mismatch" |
"artifact_conflict" | "payload_invalid" | "apply_failed" |
"cut_verification_failed" }`; it carries no raw Blender output, profile
values or source path. Task 008 consumes only a successfully validated
`FdmCutApplicationV1` result.

`export-delivery.ts` checks every generated part for one connected closed mesh,
consistent winding, K2 envelope fit and labelled connector pairing. It writes
each oriented STL in millimetres, the clearance coupon, an assembly SVG,
`fdm-delivery.v1.json` and a beginner-readable Markdown guide. Any failed
check blocks export rather than silently omitting a part.

## Skills

- `blender:fdm-plan` is read-only to the source scene. It requires an explicit
  bridge profile, snapshot, mesh target, target height and output directory;
  it runs export, inspection and rendering commands, then presents candidate
  plans. It never applies a cut or creates a deliverable collection.
- `blender:fdm-apply` requires the named `FdmCutPlanV1` plus a fresh explicit
  user approval. It executes the fixed application and delivery CLIs, reports
  their structured artifacts, and tells the user to print the clearance coupon
  before the main model.

## Architecture

```mermaid
flowchart LR
  U[User request and target height] --> S[blender:fdm-plan]
  S --> J[FdmJobV1 validator]
  J --> D[doctor and snapshot validation]
  D --> E[fixed Blender mesh export payload]
  E --> X[FdmMeshExportV1: STL and geometry hash]
  X --> I[deterministic mesh inspection]
  I --> P[candidate plans and SVG]
  P --> R[user-reviewed FdmCutPlanV1]
  R --> A[blender:fdm-apply]
  A --> C[fixed Blender cut and connector payload]
  C --> V[deterministic delivery validation]
  V --> O[STLs, coupon, assembly report, copied blend]
```

## Verification strategy

- Unit tests cover strict contracts, K2-profile values, WSL/Windows output-path
  conversion, static payload construction, binary-STL parsing, canonical hashes,
  geometry diagnostics, candidate scoring, cut-plan rejection and connector
  constraints.
- Integration tests use the existing deterministic fake stdio MCP bridge. They
  prove command ordering, no arbitrary code path, output rollback, stale-plan
  rejection and stable error objects without requiring a running Blender.
- Fixture meshes cover a printable closed solid, an oversized solid, open and
  non-manifold geometry, multiple components, an insufficient connector wall
  and a changed geometry fingerprint.
- Manual acceptance uses the normal K2 with PLA: first print the generated
  clearance coupon, choose the measured fitting level, inspect every STL and
  support strategy in Creality Print, then print a small selected part before
  the complete model.
- `npm run validate` and `npm test` must pass. The repository's global
  `after_plan` and `after_work` review hooks remain applicable.

## Task dependency order

| # | Slug | Requires | Files touched | Hint |
| --- | --- | --- | --- | --- |
| 001 | fdm-artifact-contract | — | `plugins/blender/scripts/lib/fdm-contract.ts`, `plugins/blender/tests/fdm-contract.test.ts` | gpt-5.6-terra / medium |
| 002 | k2-printer-profile | — | `plugins/blender/scripts/lib/k2-profile.ts`, `plugins/blender/tests/k2-profile.test.ts` | gpt-5.6-luna / low |
| 003 | artifact-paths | — | `plugins/blender/scripts/lib/artifact-path.ts`, `plugins/blender/tests/artifact-path.test.ts` | gpt-5.6-terra / medium |
| 004 | controlled-mesh-export | 001, 002, 003 | `plugins/blender/scripts/lib/export-payload.ts`, `plugins/blender/scripts/export-mesh.ts`, `plugins/blender/tests/export-payload.test.ts`, `plugins/blender/tests/export-mesh.test.ts` | gpt-5.6-sol / high |
| 005 | mesh-inspection | 001, 004 | `plugins/blender/scripts/lib/binary-stl.ts`, `plugins/blender/scripts/lib/mesh-analysis.ts`, `plugins/blender/scripts/inspect-mesh.ts`, `plugins/blender/tests/binary-stl.test.ts`, `plugins/blender/tests/mesh-analysis.test.ts`, `plugins/blender/tests/inspect-mesh.test.ts` | gpt-5.6-sol / high |
| 006 | deterministic-cut-plans | 001, 002, 005 | `plugins/blender/scripts/lib/cut-plan.ts`, `plugins/blender/scripts/render-plan.ts`, `plugins/blender/tests/cut-plan.test.ts`, `plugins/blender/tests/render-plan.test.ts` | gpt-6-astra / high |
| 007 | controlled-cut-application | 001, 004, 006 | `plugins/blender/scripts/lib/apply-payload.ts`, `plugins/blender/scripts/apply-cut.ts`, `plugins/blender/tests/apply-payload.test.ts`, `plugins/blender/tests/apply-cut.test.ts` | gpt-6-astra / xhigh |
| 008 | connectors-and-delivery | 001, 002, 005, 007 | `plugins/blender/scripts/lib/connectors.ts`, `plugins/blender/scripts/export-delivery.ts`, `plugins/blender/tests/connectors.test.ts`, `plugins/blender/tests/export-delivery.test.ts` | gpt-6-astra / high |
| 009 | fdm-skill-orchestration | 004, 006, 007, 008 | `plugins/blender/.claude-plugin/plugin.json`, `plugins/blender/.codex-plugin/plugin.json`, `plugins/blender/plugin.yaml`, `plugins/blender/skills/fdm-plan/SKILL.md`, `plugins/blender/skills/fdm-apply/SKILL.md`, `plugins/blender/README.md`, `plugins/blender/tests/plugin-contract.test.ts`, `plugins/blender/tests/cli-integration.test.ts` | gpt-6-astra / high |

The dispatch waves have no overlapping files: `001, 002, 003` → `004` → `005`
→ `006` → `007` → `008` → `009`. Each task is sized for the repository's
20 KB warning limit and is independently testable.

## Sources consulted

- [Creality K2 User Manual](https://wiki.creality.com/products/fully-enclosed/k2/%E5%A4%9A%E8%AF%AD%E7%A7%8D%E8%AF%B4%E6%98%8E%E4%B9%A6/k2-sm-001_%E8%AF%B4%E6%98%8E%E4%B9%A6%28%E8%8B%B1%E6%96%87%29.pdf): standard K2 FFF technology, 260 mm cube, 0.4 mm nozzle, 1.75 mm filament, PLA/PETG/ABS/PLA-CF/PET support, 300 °C nozzle limit, 100 °C bed, PEI plate, auto levelling, Creality Print 6.0+, G-code/3MF support.
- [Creality K2 series comparison](https://www.creality.com/campaigns/k2-series-buying-guide): distinguishes K2's 260 mm cube from the K2 Pro and K2 Plus variants.
