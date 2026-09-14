---
task: 9
slug: fdm-skill-orchestration
requires: [4, 6, 7, 8]
status: pending
model: gpt-6-astra
effort: high
files:
  - plugins/blender/.claude-plugin/plugin.json
  - plugins/blender/.codex-plugin/plugin.json
  - plugins/blender/plugin.yaml
  - plugins/blender/skills/fdm-plan/SKILL.md
  - plugins/blender/skills/fdm-apply/SKILL.md
  - plugins/blender/README.md
  - plugins/blender/tests/plugin-contract.test.ts
  - plugins/blender/tests/cli-integration.test.ts
---

# Task Ninth — FDM Skill Orchestration

Read `000-overview.md` first.

## Interfaces

This task consumes these exact dependency contracts:

| Dependency | Contract consumed | Use in this task |
| --- | --- | --- |
| 004 — controlled-mesh-export | `FdmMeshExportV1` from `export-mesh.ts`, bound to the source snapshot fingerprint and object identity | `blender:fdm-plan` begins only after the controlled source export succeeds. |
| 006 — deterministic-cut-plans | `FdmInspectionV1`, named `FdmCutPlanV1`, and deterministic candidate SVG/JSON from `inspect-mesh.ts` and `render-plan.ts` | `blender:fdm-plan` presents candidates; `blender:fdm-apply` accepts one named, geometry-bound plan. |
| 007 — controlled-cut-application | `apply-cut.ts` with its explicit approval flag, fixed payload, `FDM_<job-id>` generated collection, and new output `.blend` | `blender:fdm-apply` invokes the deterministic application only after fresh user approval. |
| 008 — connectors-and-delivery | `export-delivery.ts`, validated millimetre STLs, connector STL set, clearance coupon, assembly SVG, `fdm-delivery.v1.json`, and Markdown guide | `blender:fdm-apply` reports the completed delivery and its required inspection steps. |

The user-facing contracts produced here are the discoverable `blender:fdm-plan`
and `blender:fdm-apply` skills, matched Claude/Codex/Hermes plugin metadata,
and README instructions that lead only to the reviewed STL, coupon, report and
copied-Blender-file workflow. They never offer G-code generation, slicing
control or file transfer to the printer.

## Steps

- [ ] Extend `plugins/blender/.claude-plugin/plugin.json` to expose `blender:fdm-plan` at `skills/fdm-plan/SKILL.md` and `blender:fdm-apply` at `skills/fdm-apply/SKILL.md`, preserving every existing plugin entry; the resulting Claude manifest advertises both FDM skills exactly once.

- [ ] Make the identical two-skill registration in `plugins/blender/.codex-plugin/plugin.json`; the normalized Codex skill identifiers and skill paths match the Claude manifest exactly.

- [ ] Add the same two skill identifiers and paths to the Hermes manifest at `plugins/blender/plugin.yaml`; all three manifests describe the same FDM entry points without changing any existing non-FDM plugin metadata.

- [ ] Write `plugins/blender/skills/fdm-plan/SKILL.md` so it requires an explicit bridge profile, `scene-snapshot.v1.json`, one mesh target, `targetHeightMm`, and a WSL-visible output directory before it creates a canonical `FdmJobV1`; missing or ambiguous input stops the workflow before any command runs.

- [ ] In `blender:fdm-plan`, prescribe this deterministic sequence and no application command: `export-mesh.ts` consumes `FdmJobV1` and writes `FdmMeshExportV1`; `inspect-mesh.ts` consumes that export and produces `FdmInspectionV1`; `render-plan.ts` consumes the inspection and writes the candidate SVG/JSON plus named `FdmCutPlanV1` candidates. State that the controlled export is source-scene read-only, stop after presenting candidates, and never call `apply-cut.ts` or `export-delivery.ts`.

- [ ] Write `plugins/blender/skills/fdm-apply/SKILL.md` so it first requires the selected named `FdmCutPlanV1` and fresh, explicit user approval of that exact plan after the candidate SVG/report review; a prior generic request or an unnamed candidate must stop before application.

- [ ] In `blender:fdm-apply`, prescribe only the deterministic `apply-cut.ts --approve` command followed by `export-delivery.ts`; report the copied output `.blend`, generated `FDM_<job-id>` collection, validated part and connector STLs, clearance coupon, assembly SVG, `fdm-delivery.v1.json`, and guide. Explicitly prohibit arbitrary Blender code, G-code and 3MF creation, slicer control, and printer/network transfer.

- [ ] Add the required beginner handoff to both skills and the README: print the 0.15/0.25/0.35 mm radial-clearance coupon first, choose the measured fitting level, inspect every STL, orientation, supports, and material settings in Creality Print, then print a small selected part before the full model. Explain that Creality Print inspection is required and cannot be replaced by the deterministic checks.

- [ ] Update `plugins/blender/README.md` with a two-stage example: use `blender:fdm-plan` to obtain reviewed `FdmCutPlanV1` candidates, then use `blender:fdm-apply` only after a fresh approval for the selected plan. Document the K2 v1 scope—standard K2, PLA, 0.4 mm nozzle, 1.75 mm filament, and the 250 × 250 × 250 mm planner envelope—and direct users to the coupon and Creality Print inspection without claiming a guaranteed printable result.

- [ ] Add `plugins/blender/tests/plugin-contract.test.ts` that loads the Claude JSON manifest, Codex JSON manifest, and Hermes YAML manifest, normalizes their skill registrations, and asserts that both contain exactly `blender:fdm-plan` and `blender:fdm-apply` with the matching `skills/fdm-plan/SKILL.md` and `skills/fdm-apply/SKILL.md` paths. Assert that each skill document contains the required safety gates and that neither advertises G-code, slicer control, or printer transfer.

- [ ] Add `plugins/blender/tests/cli-integration.test.ts` using the deterministic fake stdio MCP bridge to prove the plan workflow orders controlled export, inspection, and render before returning named candidates; assert that it performs no cut or delivery call. In a separate case, prove application rejects absent or stale approval and, after a named-plan fresh approval, invokes only fixed `apply-cut.ts --approve` and `export-delivery.ts` paths and reports the delivery artifacts.

- [ ] Run `npm run validate`; expect static validation to pass for the three aligned manifests, both skill documents, README, and tests.

- [ ] Run `npm test`; expect all existing tests plus `plugin-contract.test.ts` and `cli-integration.test.ts` to pass, including the read-only plan path, explicit-approval gate, manifest parity, and no-G-code guarantees.

- [ ] Stage exactly `plugins/blender/.claude-plugin/plugin.json`, `plugins/blender/.codex-plugin/plugin.json`, `plugins/blender/plugin.yaml`, `plugins/blender/skills/fdm-plan/SKILL.md`, `plugins/blender/skills/fdm-apply/SKILL.md`, `plugins/blender/README.md`, `plugins/blender/tests/plugin-contract.test.ts`, and `plugins/blender/tests/cli-integration.test.ts`, then run `git commit -m "feat(blender): orchestrate FDM preparation skills"`; expect one commit containing only the eight listed implementation files.
