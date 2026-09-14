---
task: 2
slug: artifact-store-and-hash
requires: [1]
status: pending
model: gpt-6-astra
effort: high
files:
  - plugins/blender/scripts/lib/fdm-artifact.ts
  - plugins/blender/scripts/lib/geometry-fingerprint.ts
  - plugins/blender/tests/fdm-artifact.test.ts
  - plugins/blender/tests/geometry-fingerprint.test.ts
---

# Task Second — Artifact Store and Hash

Read `000-overview.md` first.

## Goal

Implement strict artifact references, canonical binary-STL hashes, and safe
artifact-stage publication. Every reference binds the derived job fingerprint
and source geometry fingerprint. Contract code must never delete, overwrite,
or clean up a pre-existing staging or final directory.

## Files

- `plugins/blender/scripts/lib/fdm-artifact.ts`
- `plugins/blender/scripts/lib/geometry-fingerprint.ts`
- `plugins/blender/tests/fdm-artifact.test.ts`
- `plugins/blender/tests/geometry-fingerprint.test.ts`

## Interfaces

Consume `HexSha256`, `FdmContractError`, the core parser helpers, and the RFC
6901 JSON-Pointer rules from task 001. `fingerprintFdmJobV1` remains the sole
derivation of a job fingerprint; an artifact reference never accepts it as a
job field.

`ArtifactKindV1` is exactly `"mesh-export"`, `"inspection"`, `"cut-plan"`,
`"cut-result"`, or `"delivery"`. `FdmJobArtifactRefV1` has exactly
`schemaVersion`, `kind`, `jobFingerprint`, `sourceGeometryFingerprint`, and
`path`, with `schemaVersion: 1`. Its root is exactly
`jobs/<jobFingerprint>`; the reference path is output-directory-relative,
never absolute.

The public artifact API is exactly:

```ts
artifactLocation(kind, jobFingerprint): { directory: string, manifest: string }
createFdmJobArtifactRefV1(kind, binding): FdmJobArtifactRefV1
parseFdmJobArtifactRefV1(value, binding): FdmJobArtifactRefV1
Corrected publication model: beginArtifactStage(outputDirectory, kind, binding) creates the only acceptable new directory.next and returns StageHandleV1; publishArtifactStage(handle) publishes only that handle. Tests must separate successful begin/publish from external pre-existing-stage and pre-existing-final conflict cases; never require both conditions in one case.
resolveArtifactPath(outputDirectory, reference): string
publishArtifactStage(outputDirectory, kind, binding, stageDirectory): string
```

Do not add another artifact-reference constructor, parser, root-path helper,
or public publication API. In every create, parse, and publish call, `binding`
is exactly `{ jobFingerprint: HexSha256, sourceGeometryFingerprint: HexSha256
}`. Creation copies both values into the reference. Parsing accepts both only
when they equal the supplied binding. Results are cloned and deeply frozen.

`artifactLocation` returns these final, output-directory-relative locations;
an artifact reference `path` is always the corresponding `manifest` value.

| Kind | `directory` | Stage directory | `manifest` |
| --- | --- | --- | --- |
| `mesh-export` | `jobs/<jobFingerprint>/mesh` | `jobs/<jobFingerprint>/mesh.next` | `jobs/<jobFingerprint>/mesh/mesh-export.v1.json` |
| `inspection` | `jobs/<jobFingerprint>/inspection` | `jobs/<jobFingerprint>/inspection.next` | `jobs/<jobFingerprint>/inspection/fdm-inspection.v1.json` |
| `cut-plan` | `jobs/<jobFingerprint>/plan` | `jobs/<jobFingerprint>/plan.next` | `jobs/<jobFingerprint>/plan/fdm-cut-plan.v1.json` |
| `cut-result` | `jobs/<jobFingerprint>/cut` | `jobs/<jobFingerprint>/cut.next` | `jobs/<jobFingerprint>/cut/cut-result.v1.json` |
| `delivery` | `jobs/<jobFingerprint>/delivery` | `jobs/<jobFingerprint>/delivery.next` | `jobs/<jobFingerprint>/delivery/fdm-delivery.v1.json` |

`artifactLocation` must validate its direct inputs: a malformed kind is
`artifact_ref_invalid` at `/kind`; a malformed job fingerprint is
`fingerprint_invalid` at `/jobFingerprint`. It must not coerce either value.
Every generated directory and manifest must use only safe non-empty
slash-separated segments.

`resolveArtifactPath` accepts a valid job `outputDirectory` and a valid
reference, returning an absolute path under that output directory. It rejects
an absolute reference, empty, dot, or parent segment, backslash, NUL, CR, LF,
traversal, sibling-prefix escape, and a result outside the output directory.
It does not create, remove, or inspect a filesystem location.

`publishArtifactStage` validates `outputDirectory`, `kind`, `binding`, and
that `stageDirectory` is exactly the mapped `<directory>.next` sibling beneath
the resolved output directory. It returns the absolute mapped final directory.
Publication is only an atomic rename of that newly-created stage to the mapped
final directory. An existing mapped stage is `artifact_conflict` at
`/stageDirectory`; an existing mapped final directory is `artifact_conflict`
at `/directory`. An unsafe, malformed, or non-mapped stage path is
`path_invalid` at `/stageDirectory`; an unsafe output directory is
`path_invalid` at `/outputDirectory`. Do not delete, replace, rename away, or
empty a pre-existing stage or final directory to make publication succeed.
The contract layer must preserve sentinel files and unrelated paths exactly.

Use these stable error rules. A missing required field points to that field;
an unknown field points to its RFC 6901-escaped member name.

| Condition | Code | Pointer |
| --- | --- | --- |
| Invalid reference shape, schema, kind, or fixed mapped location | `artifact_ref_invalid` | Affected reference field: `/schemaVersion`, `/kind`, or `/path` |
| Malformed reference fingerprint | `fingerprint_invalid` | `/jobFingerprint` or `/sourceGeometryFingerprint` |
| Malformed binding fingerprint | `fingerprint_invalid` | `/binding/jobFingerprint` or `/binding/sourceGeometryFingerprint` |
| Parsed reference binding differs | `artifact_ref_invalid` | Differing reference fingerprint field |
| Unsafe relative path or unsafe resolution | `path_invalid` | `/path` or `/outputDirectory` |
| Invalid or non-mapped publish-stage path | `path_invalid` | `/stageDirectory` |
| Existing mapped stage or final directory | `artifact_conflict` | `/stageDirectory` or `/directory` |
| Short header, absent count, truncated record, or trailing bytes | `fingerprint_invalid` | `/header`, `/triangleCount`, `/triangles/<index>`, or `/trailingBytes` |

`sourceGeometryFingerprint` accepts binary-STL bytes and returns `HexSha256`.
It represents each triangle as its nine IEEE-754 little-endian float32 vertex
values, omits every normal, cyclically rotates the three 12-byte vertex groups
to their lexicographically smallest representation without reversing winding,
sorts the 36-byte records lexicographically, prefixes the record count as an
unsigned little-endian uint32, then SHA-256 hashes the bytes.
`stlByteSha256` accepts the same bytes and hashes every byte, including the
80-byte header and normals.

## Work

- [ ] Add failing `fdm-artifact.test.ts` cases for every exact
  `artifactLocation` directory and manifest mapping, including `cut-result` to
  `cut/cut-result.v1.json`. Direct invalid-input tests must prove malformed
  kinds produce `artifact_ref_invalid` at `/kind` and malformed job
  fingerprints produce `fingerprint_invalid` at `/jobFingerprint`.
- [ ] Add failing construction tests that call only
  `createFdmJobArtifactRefV1(kind, binding)`. Prove the immutable result has
  precisely the five allowed fields, copies the binding values, and has the
  mapped relative manifest path.
- [ ] Add failing parser tests that call only
  `parseFdmJobArtifactRefV1(value, binding)`. Reject unknown or missing keys,
  non-1 schema versions, invalid kinds, malformed fingerprints, mismatched
  bindings, and unsafe or non-mapped reference paths.
- [ ] Add failing resolution tests that call only
  `resolveArtifactPath(outputDirectory, reference)`. Prove a valid mapping
  resolves beneath the given output directory. Cover absolute references,
  traversal, empty/dot/parent segments, backslashes, NUL/CR/LF, control
  characters, output-root escapes, and sibling-prefix escapes.
- [ ] Assert the defined code and exact JSON Pointer for every malformed
  direct input, reference, binding, resolution, and stage-path category. Do
  not use a generic root pointer where a listed field pointer exists.
- [ ] Add failing publication tests with temporary directories. For every
  table row, prove that only its exact `directory.next` can publish to its
  `directory`, that success atomically renames the accepted newly-created
  stage and returns the absolute final directory, and that `cut.next` maps to
  `cut`.
- [ ] Add collision tests for a pre-existing mapped stage and final directory.
  Each must assert `artifact_conflict`, `/stageDirectory` or `/directory` as
  applicable, and byte-for-byte preservation of sentinel contents. Assert
  that no publication path deletes a pre-existing stage to proceed.
- [ ] Add failing `geometry-fingerprint.test.ts` vectors for complete binary
  STL framing: 80-byte header, little-endian uint32 triangle count, and exactly
  50 bytes per declared triangle.
- [ ] Add canonical-geometry vectors proving that header, normals, triangle
  record order, and cyclic vertex rotation leave
  `sourceGeometryFingerprint` unchanged, while a vertex change or reversed
  winding changes it. Prove `stlByteSha256` changes for every changed file
  byte, including header and normal bytes.
- [ ] Add malformed-STL tests for truncated header, count, or record data and
  trailing bytes. Each must report `fingerprint_invalid` and its stable JSON
  Pointer.
- [ ] Implement only the exact interfaces and validations above. Keep the
  artifact module to reference creation/parsing, path resolution, deterministic
  stage naming, conflict detection, and atomic rename; do not export, inspect,
  cut, create delivery contents, invoke Blender or MCP, or operate a printer.

## Verification

- [ ] Run `node --test plugins/blender/tests/fdm-artifact.test.ts plugins/blender/tests/geometry-fingerprint.test.ts`; both targeted suites pass.
- [ ] Run `node scripts/validate-marketplaces.ts`; it exits with status 0.
- [ ] Run `node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/*/tests/*.test.ts`; it exits with status 0.

## Commit

- [ ] Run `git add plugins/blender/scripts/lib/fdm-artifact.ts plugins/blender/scripts/lib/geometry-fingerprint.ts plugins/blender/tests/fdm-artifact.test.ts plugins/blender/tests/geometry-fingerprint.test.ts`.
- [ ] Run `git diff --cached --check`; it reports no whitespace errors.
- [ ] Run `git diff --cached --name-only` and confirm it lists exactly `plugins/blender/scripts/lib/fdm-artifact.ts`, `plugins/blender/scripts/lib/geometry-fingerprint.ts`, `plugins/blender/tests/fdm-artifact.test.ts`, and `plugins/blender/tests/geometry-fingerprint.test.ts`.
- [ ] Run `git diff --cached -- .newton/specs/2026-09-12-blender-fdm-contracts/002-artifact-store-and-hash.md` and confirm it contains no task-plan file; the staged index contains exactly the four implementation and test files above.
- [ ] Run `git commit -m "feat(blender): add artifact store and STL hashes"`; the commit contains exactly the four staged files above.
