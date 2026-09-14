---
task: 3
slug: artifact-paths
requires: []
status: pending
model: gpt-5.6-terra
effort: medium
files:
  - plugins/blender/scripts/lib/artifact-path.ts
  - plugins/blender/tests/artifact-path.test.ts
---

# Task Third — Artifact Paths

Read `000-overview.md` first.

## Goal

Provide one small, deterministic boundary for FDM artifact destinations. It
accepts only an absolute WSL path located on a Windows drive mount, derives the
matching Windows path for Blender's static payloads, confines named artifacts
to that directory, and writes each artifact through a same-directory temporary
file followed by an atomic rename. It must neither load bridge profiles nor
include profile values in errors, logs, or returned objects.

## Interfaces

This task consumes the `FdmJobV1.outputDirectory` string contract described in
the overview, without importing `fdm-contract.ts`: its caller passes that
already parsed WSL-visible directory string to `resolveArtifactDirectoryV1`.

This task produces these exact contracts from
`plugins/blender/scripts/lib/artifact-path.ts`:

- `ArtifactPathErrorV1`, an `Error` subclass with a stable `code` of
  `invalid_artifact_directory`, `invalid_artifact_name`, `artifact_escape`, or
  `artifact_write_failed`; its public message is generic and its fields contain
  no source bridge-profile text, command, environment value, or secret.
- `ArtifactDirectoryV1` with exact fields `version: "artifact-directory.v1"`,
  `wslDirectory: string`, and `windowsDirectory: string`.
- `ArtifactFileV1` with exact fields `version: "artifact-file.v1"`,
  `directory: ArtifactDirectoryV1`, `name: string`, `wslPath: string`, and
  `windowsPath: string`.
- `resolveArtifactDirectoryV1(wslDirectory: string): ArtifactDirectoryV1`,
  `resolveArtifactFileV1(directory: ArtifactDirectoryV1, name: string):
  ArtifactFileV1`, and `writeArtifactAtomicallyV1(file: ArtifactFileV1,
  contents: Uint8Array): Promise<void>`.

`export-mesh.ts`, `render-plan.ts`, `apply-cut.ts`, and `export-delivery.ts`
will consume `ArtifactDirectoryV1` and `ArtifactFileV1` for every planned,
temporary, and final output. Their static Blender payload builders will use
only `windowsPath`; Node-side validation and file writes will use only
`wslPath`.

- [ ] Create `plugins/blender/scripts/lib/artifact-path.ts` with the three
  exported interfaces, error class, and functions named above. Keep the module
  independent of bridge-profile, MCP-session, doctor, and snapshot modules so
  no profile data can enter its values or failures.

- [ ] Implement `resolveArtifactDirectoryV1` to reject non-strings, empty or
  whitespace-only values, NUL bytes, relative paths, and paths that do not
  normalize to `/mnt/<single ASCII drive letter>/...`. Resolve `.` and `..`
  using Node's POSIX path handling; then require the canonical result to remain
  below its `/mnt/<drive>` root. Return a normalized absolute `wslDirectory`
  without a trailing slash (except a drive root) and a `windowsDirectory` that
  maps `/mnt/c/work/out` exactly to `C:\\work\\out` with the drive letter
  uppercased.

- [ ] Implement `resolveArtifactFileV1` to accept a bare filename only: reject
  empty names, `.`, `..`, names containing `/`, `\\`, NUL, or any normalized
  value that changes directory. Build both paths from the resolved directory
  and name, then prove with relative-path checks that `wslPath` and
  `windowsPath` remain immediate children of their respective directories.
  Return the exact same directory object supplied by the caller.

- [ ] Implement `writeArtifactAtomicallyV1` with Node filesystem promises. It
  must create the resolved destination directory recursively, write contents
  to a uniquely named hidden temporary file inside that same directory using
  exclusive creation, close the handle, and rename it to `file.wslPath`. On a
  write, close, or rename failure, remove only the temporary file it created
  and throw `ArtifactPathErrorV1` with code `artifact_write_failed`; never
  remove, truncate, or rename another artifact. Successful writes must leave
  no matching temporary file behind and may replace the one declared final
  artifact only at the rename step.

- [ ] Add `plugins/blender/tests/artifact-path.test.ts` with table-driven tests
  that prove `/mnt/c/FDM Jobs/demo` resolves to the canonical WSL path and
  `C:\\FDM Jobs\\demo`, drive letters are uppercased, and `.`/`..` segments
  that remain under the mounted drive normalize deterministically. Test
  rejection of Linux-only paths, Windows-style input, relative paths, blank
  values, NUL bytes, malformed mount roots, and traversal outside `/mnt/c`.

- [ ] Add filename tests proving normal final names such as
  `fdm-delivery.v1.json` produce direct child paths, while separators, dot
  names, empty names, NUL bytes, and traversal attempts throw the expected
  stable error code. Assert each returned object contains only the documented
  path fields and does not contain a `profile`, `command`, `token`, or `secret`
  field.

- [ ] Add filesystem tests in a temporary `/mnt/<drive>` fixture directory:
  write a first byte payload, overwrite it with a second byte payload, and
  verify readers observe the complete second payload at the final name. Force
  a failed write through a deliberately invalid final-parent fixture, assert
  `artifact_write_failed`, preserve any pre-existing final artifact, and verify
  the task's temporary filename pattern has no leftovers. Do not log fixture
  paths or error causes that could expose future bridge-profile values.

- [ ] Run `npm test -- artifact-path.test.ts` from `plugins/blender` and expect
  all artifact-path cases to pass. Run `npm run validate` from the repository
  root and expect the TypeScript and repository validation to pass.

- [ ] Review `git diff --check` and `git status --short`; then commit only
  `plugins/blender/scripts/lib/artifact-path.ts` and
  `plugins/blender/tests/artifact-path.test.ts` with message
  `feat(blender): validate atomic FDM artifact paths`.
