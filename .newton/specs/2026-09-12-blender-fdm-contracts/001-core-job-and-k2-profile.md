---
task: 001
slug: core-job-and-k2-profile
requires: []
status: pending
model: gpt-5.6-sol
effort: high
files:
  - plugins/blender/scripts/lib/fdm-contract.ts
  - plugins/blender/scripts/lib/k2-profile.ts
  - plugins/blender/tests/fdm-contract.test.ts
  - plugins/blender/tests/k2-profile.test.ts
---

# Task First — Core Job and K2 Profile

Read `000-overview.md` first.

## Goal

Implement the strict scalar, error, `FdmJobV1`, and immutable standard-Creality-K2 profile contracts required by every later FDM stage. This task establishes the profile and job boundary only. It validates the job's supplied snapshot fingerprint as a `HexSha256`; it does not import, call, duplicate, or alter foundation session, snapshot, or snapshot-fingerprint functions.

## Files

- `plugins/blender/scripts/lib/fdm-contract.ts`
- `plugins/blender/scripts/lib/k2-profile.ts`
- `plugins/blender/tests/fdm-contract.test.ts`
- `plugins/blender/tests/k2-profile.test.ts`

## Interfaces

The public core API is exactly:

- `parseHexSha256(value, path): HexSha256`
- `parseBounds6(value, path): Bounds6`
- `canonicalJson(value): string`
- `parseFdmJobV1(value): FdmJobV1`
- `fingerprintFdmJobV1(job): HexSha256`
- `CREALITY_K2_FDM_PROFILE_V1: CrealityK2FdmProfileV1`

`FdmJobV1`, `HexSha256`, `Bounds6`, `AxisV1`, `FdmContractError`, and `CrealityK2FdmProfileV1` define the values, errors, and return types used by those APIs. Do not add a public snapshot parser, snapshot verifier, snapshot fingerprint function, profile lookup, generic path API, or alternate job-fingerprint API.

`parseFdmJobV1` receives a plain input value and returns a strictly parsed job. `fingerprintFdmJobV1` accepts a valid `FdmJobV1`, canonicalizes that job, SHA-256 hashes the result, and returns a lowercase `HexSha256`. A job fingerprint is derived only by this function and is never accepted as a job field.

## Contract requirements

- `HexSha256` accepts only lowercase, 64-character SHA-256 hexadecimal strings matching `/^[0-9a-f]{64}$/`.
- `AxisV1` is exactly `X`, `Y`, or `Z`.
- `Bounds6` is exactly `[minX, minY, minZ, maxX, maxY, maxZ]`; every element is finite and each minimum is no greater than its paired maximum. `parseBounds6` rejects every invalid shape, length, numeric, finite and ordering value with `FdmContractError` code `job_invalid` at the supplied JSON Pointer.
- `canonicalJson` sorts object keys lexicographically, preserves array order, and rejects a non-finite value with `FdmContractError` code `job_invalid` at the first invalid value pointer. It supplies the canonical representation used by `fingerprintFdmJobV1`.
- `FdmContractError` has the exact name `FdmContractError`; its code is one of `job_invalid`, `artifact_ref_invalid`, `snapshot_invalid`, `fingerprint_invalid`, `profile_mismatch`, `path_invalid`, or `artifact_conflict`; and it exposes its RFC 6901 JSON Pointer as `readonly path: string`. The path is either the empty root string or begins with `/`.
- `CREALITY_K2_FDM_PROFILE_V1` has exactly `schemaVersion: 1`, `name: 'creality-k2'`, `physicalVolumeMm: [260, 260, 260]`, `plannerEnvelopeMm: [250, 250, 250]`, `nozzleDiameterMm: 0.4`, `filamentDiameterMm: 1.75`, and `defaultMaterial: 'PLA'`.
- The exported K2 profile is deeply immutable, including both nested volume arrays, so consumer mutation cannot change future validation or hashing.
- `FdmJobV1` has exactly `schemaVersion`, `profileName`, `sourceSnapshot`, `objectName`, `targetHeightMm`, `verticalAxis`, and `outputDirectory`. `schemaVersion` is `1`; `profileName` is `creality-k2`; and `sourceSnapshot` has exactly `path` and `fingerprint`.
- `sourceSnapshot.path` is an absolute POSIX path ending exactly in `/scene-snapshot.v1.json`. It contains no backslash, NUL, CR, LF, empty segment, dot segment, or parent segment. A malformed snapshot path fails as `path_invalid` at `/sourceSnapshot/path`.
- `sourceSnapshot.fingerprint` is validated only with `parseHexSha256` semantics. This task does not establish whether the snapshot exists, its path is readable, or its fingerprint matches bytes on disk; the later workflow owns that foundation validation.
- `objectName` is a string whose trimmed value is non-empty and contains no NUL, CR, or LF. Whitespace inside a Blender object name is valid. A malformed object name fails as `job_invalid` at `/objectName`.
- `targetHeightMm` is finite and strictly greater than zero. `verticalAxis` is an `AxisV1`. Inputs are not coerced.

### Output-directory grammar

`outputDirectory` is accepted if and only if it matches this grammar:

```text
safe-segment = [A-Za-z0-9][A-Za-z0-9._-]*
output-directory = /mnt/ [a-z] / safe-segment ( / safe-segment )*
```

The spaces in the production are separators, not characters. In regular-expression form, the full value is exactly `/^\/mnt\/[a-z]\/[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/`.

This accepts only a lowercase single-letter Windows/WSL volume under `/mnt/` and one or more safe slash-separated segments. It rejects a trailing slash or empty segment, a `.` or `..` segment, a backslash, NUL, CR, LF, a non-`/mnt` root, uppercase or multi-character volume names, and every character outside the safe-segment grammar. An output-directory failure is `FdmContractError` with code `path_invalid` and pointer `/outputDirectory`.

The job parser rejects every extra or missing key, invalid scalar value, malformed source snapshot, invalid snapshot path, invalid snapshot fingerprint, invalid object name, profile mismatch, non-finite number, and invalid output directory with `FdmContractError`, the applicable code, and the relevant RFC 6901 pointer. In particular, use `profile_mismatch` for a `profileName` other than `creality-k2`, `fingerprint_invalid` for an invalid `sourceSnapshot.fingerprint`, `snapshot_invalid` for an invalid `sourceSnapshot` shape, `path_invalid` for `sourceSnapshot.path` and `outputDirectory`, and `job_invalid` for `objectName`.

## Actions

- [ ] Add failing `fdm-contract` tests that call `parseHexSha256` directly for a lowercase 64-character value and for uppercase, short, non-hex, and non-string values. Exercise both the root pointer `''` and nested pointer `/sourceSnapshot/fingerprint`; assert `FdmContractError` name, `fingerprint_invalid` code, and the supplied RFC 6901 pointer.
- [ ] Add failing `fdm-contract` tests that call `parseBounds6` directly for a valid six-number tuple and reject a non-array, wrong length, non-number, `NaN`, `Infinity`, `-Infinity`, and each inverted X, Y, and Z pair. Assert every rejection is `FdmContractError` with code `job_invalid` and retains the supplied pointer.
- [ ] Add failing `fdm-contract` tests that call `canonicalJson` directly: objects with different source insertion orders produce the same lexicographically ordered JSON; arrays retain their source order; and `NaN`, `Infinity`, and `-Infinity` are rejected without coercion. Assert every non-finite rejection is `FdmContractError` with code `job_invalid` at the first invalid value pointer, including a nested object or array value. Assert the fixed vector `canonicalJson({ b: [true, 'x'], a: 1 }) === '{"a":1,"b":[true,"x"]}'` and that its SHA-256 is exactly `63e8063d9dc6f0fd5a24b4706818a165fd57c3531b74466cf5dea62bff09b0b6`.
- [ ] Add a reusable valid job input fixture that uses `schemaVersion: 1`, `profileName: 'creality-k2'`, `sourceSnapshot.path: '/mnt/c/Users/leonardo/scenes/scene-snapshot.v1.json'`, a lowercase SHA-256 snapshot fingerprint, a non-empty object name, positive finite target height, `verticalAxis: 'Z'`, and `/mnt/c/Users/leonardo/print-jobs` as the output directory.
- [ ] Add failing `fdm-contract` tests that call `parseFdmJobV1` directly, verify the valid fixture returns exactly the declared job fields, and verify `fingerprintFdmJobV1` yields the same lowercase 64-character value for independently parsed equivalent jobs. Verify a changed canonical job field changes the fingerprint.
- [ ] Add failing `fdm-contract` tests for strict job parsing: reject extra or missing job keys, an input `fingerprint` field, an unknown profile, an invalid source-snapshot object, an invalid snapshot fingerprint, non-positive, `NaN`, infinite, or non-number target height, and every axis other than `X`, `Y`, or `Z`. Verify that the error `path` is readonly and preserves each supplied RFC 6901 pointer.
- [ ] Add source-snapshot path boundary tests through `parseFdmJobV1`. Accept an absolute POSIX path ending exactly in `/scene-snapshot.v1.json`; reject a relative path, a path with another filename or suffix, an empty segment, `.` or `..` segment, backslash, NUL, CR, or LF. Assert each malformed path fails as `path_invalid` at `/sourceSnapshot/path`.
- [ ] Add object-name boundary tests through `parseFdmJobV1`. Accept internal whitespace such as `'Body Main'`; reject a non-string, an empty or whitespace-only value, and values containing NUL, CR, or LF. Assert each fails as `job_invalid` at `/objectName`.
- [ ] Test only the six core APIs; do not import, mock, spy on, or call a foundation snapshot function.
- [ ] Add output-directory boundary tests through `parseFdmJobV1`. Accept exactly these examples: `/mnt/a/x`, `/mnt/z/one/two`, `/mnt/c/Users/leonardo/print-jobs`, and `/mnt/d/cache.v1/v1.0`. Reject exactly these boundaries: `/mnt/a`, `/mnt/a/`, `/mnt/A/job`, `/mnt/aa/job`, `/tmp/a/job`, `/mnt/a//job`, `/mnt/a/./job`, `/mnt/a/../job`, `/mnt/a/job\\nested`, `/mnt/a/job\u0000nested`, `/mnt/a/job\nnested`, `/mnt/a/job\rnested`, `/mnt/a/job name`, and `/mnt/a/_job`. Assert each fails as `path_invalid` at `/outputDirectory`.
- [ ] Implement `FdmContractError`, `parseHexSha256`, `parseBounds6`, `canonicalJson`, `parseFdmJobV1`, and `fingerprintFdmJobV1` in `fdm-contract.ts` with the exact contract behavior. Internally validate `AxisV1` as part of job parsing without exposing another public parser.
- [ ] Add failing `k2-profile` tests that import `CREALITY_K2_FDM_PROFILE_V1`, assert every exact K2 field, and prove that assignments to its top-level properties and elements of both nested volume arrays fail or leave the exported profile unchanged.
- [ ] Implement `CrealityK2FdmProfileV1` and export the deeply immutable `CREALITY_K2_FDM_PROFILE_V1` in `k2-profile.ts`.
- [ ] Run `node scripts/validate-marketplaces.ts` and confirm it exits successfully with no validation failures.
- [ ] Run `node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/*/tests/*.test.ts` and confirm all existing tests plus the two new FDM contract suites pass.
- [ ] Stage exactly `plugins/blender/scripts/lib/fdm-contract.ts`, `plugins/blender/scripts/lib/k2-profile.ts`, `plugins/blender/tests/fdm-contract.test.ts`, and `plugins/blender/tests/k2-profile.test.ts`.
- [ ] After staging and before committing, run `git diff --cached --name-only` and stop unless its output is exactly these four paths, in this order, with no additional staged path: `plugins/blender/scripts/lib/fdm-contract.ts`, `plugins/blender/scripts/lib/k2-profile.ts`, `plugins/blender/tests/fdm-contract.test.ts`, and `plugins/blender/tests/k2-profile.test.ts`.
- [ ] Commit the staged files with message `feat(blender): add FDM job and K2 profile contracts`.

## Acceptance criteria

- The only public core APIs introduced by this task are `parseHexSha256`, `parseBounds6`, `canonicalJson`, `parseFdmJobV1`, `fingerprintFdmJobV1`, and `CREALITY_K2_FDM_PROFILE_V1`, with the overview-defined signatures and values.
- Scalar, canonical JSON, error, job, output-directory, and K2-profile behavior matches `000-overview.md`, including the exact canonical JSON SHA-256 vector, source-snapshot POSIX-path constraints, object-name constraints, and the exact `/mnt/[a-z]/` safe-segment grammar and boundary examples above.
- The K2 profile cannot be mutated through top-level fields or either nested volume array.
- Job fingerprints are canonical, deterministic, lowercase SHA-256 values derived only after strict job validation.
- Tests establish no dependency on foundation snapshot functions: parsing validates only the supplied snapshot fingerprint's hexadecimal form.
- `parseBounds6` invalid shape, length, numeric, finite and ordering values fail with `job_invalid` at the supplied JSON Pointer; `canonicalJson` non-finite values fail with `job_invalid` at the first invalid value pointer. All invalid values fail with the declared contract error semantics, including a readonly RFC 6901 `path`, and never silently coerce input.
- Before the task commit, `git diff --cached --name-only` equals exactly the four task implementation and test paths, with no other staged file.
- `node scripts/validate-marketplaces.ts` and `node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/*/tests/*.test.ts` pass before the commit.
