---
task: 2
slug: k2-printer-profile
requires: []
status: pending
model: gpt-5.6-luna
effort: low
files:
  - plugins/blender/scripts/lib/k2-profile.ts
  - plugins/blender/tests/k2-profile.test.ts
---

# Task Second — K2 Printer Profile

Read `000-overview.md` first.

## Goal

Define the built-in, immutable `CrealityK2FdmProfileV1` for the standard
Creality K2 and make its conservative 250 mm planning envelope independently
testable. This profile is a planning constraint; it does not alter a printer,
create G-code, or represent K2 Plus or K2 Pro hardware.

## Interfaces

Produces `CrealityK2FdmProfileV1` from
`plugins/blender/scripts/lib/k2-profile.ts`. The exported interface must model
the profile id and version, standard-K2 model name, official build volume,
conservative planner envelope, 0.4 mm nozzle, 1.75 mm filament, PLA default,
300 C nozzle limit, 100 C bed limit, PEI spring-steel plate, automatic
levelling, minimum Creality Print 6.0 requirement, and source citations.

Produces `CREALITY_K2_FDM_PROFILE_V1`, the frozen
`CrealityK2FdmProfileV1` instance, and
`requireCrealityK2FdmProfileV1(printerName: string)`, which returns that
instance only for the standard Creality K2 and rejects K2 Plus, K2 Pro, empty,
and unsupported printer names.

Consumes only a caller-supplied printer-name string. Future `FdmJobV1`, mesh
inspection, cut-plan, application, and delivery code consume the exported
profile contract; this task must not import bridge, scene, geometry, or job
contracts.

## Steps

- [ ] Create `plugins/blender/scripts/lib/k2-profile.ts` with the exported `CrealityK2FdmProfileV1` interface, `CREALITY_K2_FDM_PROFILE_V1`, and `requireCrealityK2FdmProfileV1(printerName: string)`.

- [ ] Encode the standard K2 values in `CREALITY_K2_FDM_PROFILE_V1`: profile id `creality-k2-fdm-v1`, printer name `Creality K2`, official build volume `{ x: 260, y: 260, z: 260 }` mm, planner envelope `{ x: 250, y: 250, z: 250 }` mm, `0.4` mm nozzle, `1.75` mm filament, PLA default, `300` C nozzle maximum, `100` C bed maximum, PEI spring-steel plate, automatic levelling, and Creality Print `6.0` minimum.

- [ ] Add the two overview-cited source URLs to the profile's immutable citation data: the Creality K2 User Manual and the Creality K2 series comparison page.

- [ ] Make the profile deeply immutable by freezing every exported object and array reachable from `CREALITY_K2_FDM_PROFILE_V1`; attempts to mutate nested dimensions or citations must not alter subsequent reads.

- [ ] Implement `requireCrealityK2FdmProfileV1` so a trimmed, case-insensitive standard-K2 request resolves to `CREALITY_K2_FDM_PROFILE_V1`, while names containing `Plus` or `Pro` and every other invalid name throw a stable `Error` explaining that v1 supports only the standard Creality K2.

- [ ] Create `plugins/blender/tests/k2-profile.test.ts` that imports only the profile module and proves every stated profile value, including that the official 260 mm cube and conservative 250 mm cube are distinct.

- [ ] Add test cases proving that the exported object, nested dimension objects, and citations cannot be mutated, and that later reads still return the canonical values.

- [ ] Add test cases proving `requireCrealityK2FdmProfileV1` accepts standard-K2 casing and surrounding whitespace, returns the canonical object identity, and rejects K2 Plus, K2 Pro, empty, and unrelated model names with the stable standard-K2-only error.

- [ ] Run `npm test -- plugins/blender/tests/k2-profile.test.ts`; expect the K2-profile suite to pass with no failures.

- [ ] Run `npm run validate`; expect validation to complete successfully without changes outside the two listed files.

- [ ] Inspect the index with `git diff --cached --name-only`; if any path is already staged, stop and preserve it for its owner before staging this task's files.

- [ ] Stage exactly `plugins/blender/scripts/lib/k2-profile.ts` and `plugins/blender/tests/k2-profile.test.ts` with `git add plugins/blender/scripts/lib/k2-profile.ts plugins/blender/tests/k2-profile.test.ts`.

- [ ] Verify `git diff --cached --name-only` lists exactly the two task files, then commit them with `git commit -m "feat(blender): add K2 FDM printer profile"`; expect one commit containing only those files.
