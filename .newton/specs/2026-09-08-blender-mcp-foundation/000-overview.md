---
plan: blender-mcp-foundation
created: 2026-09-08
status: in_progress
tasks: 6
---

# Blender Plugin — MCP Foundation

## Goal

Create the first, reusable foundation for a new `blender` marketplace plugin.
It will let a Codex user safely diagnose an existing official Blender Lab MCP
bridge and capture a deterministic, read-only scene snapshot. The skills will
interpret the user's request and explain the result; TypeScript scripts will
own configuration parsing, process control, MCP protocol exchange, scene
reads, validation, and artifact generation.

The target is a beginner-friendly workflow that works when Codex runs in WSL
and Blender runs on Windows, without hard-coding any machine-specific path or
modifying Blender merely to inspect a scene.

## Non-goals

- Installing or enabling the Blender add-on, downloading the official MCP
  server, or rewriting Codex/Blender configuration without a later explicit
  request.
- Generic arbitrary `bpy` execution, scene edits, rendering, or saving files.
- Mesh cutting, connector design, STL/3MF/G-code export, support generation,
  or slicing. These belong to the dependent FDM preparation plan.
- Assuming the user's printer is a K2 Plus. The current printer is recorded as
  a filament-based Creality K2; its exact hardware profile is an input to the
  later print-preparation plan.
- Storing credentials, API keys, home-directory paths, or a copy of a user's
  `.blend` file in the plugin repository.

## Entry state

The marketplace currently ships `newton`, `lgtm`, and `synapse`. It validates
every plugin's Claude, Codex, and Hermes manifests with `npm run validate`, and
the Node test command automatically includes `plugins/*/tests/*.test.ts` with a
95% line/function coverage threshold over `plugins/*/scripts/lib/**`.

The user's confirmed Windows/WSL arrangement has an official Blender Lab
add-on listening on an internal TCP socket and an official stdio bridge that
can initialize and perform a live `get_objects_summary` call. That bridge is
environment-specific and is deliberately treated as an external prerequisite.

## Decisions

| # | Decision | Rationale |
| --- | --- | --- |
| 1 | Deliver `plugins/blender/` as a standalone marketplace plugin with matching Claude, Codex, and Hermes manifests. | It follows the repository's existing distribution model and makes the workflow installable without coupling it to Newton. |
| 2 | Expose two skills: `blender:setup` and `blender:scene`. | Setup diagnoses a pre-existing bridge; scene captures safe, read-only evidence. Narrow scopes make automatic matching reliable. |
| 3 | The plugin does not bundle, install, or alter the official Blender MCP bridge by default. | The bridge must run where Blender can reach its local add-on socket; the exact launcher differs by host and user installation. |
| 4 | A user-provided JSON bridge profile is the only process-launch input. Its schema contains executable, arguments, non-secret environment values, working directory, and bounded timeouts. | It avoids hard-coded Windows paths and prevents the skill from assembling shell command strings. |
| 5 | All bridge interaction goes through one deterministic, line-delimited JSON-RPC stdio client. A composite command opens one process, initializes once, calls the requested tools in order, and exits cleanly. | It eliminates repeated MCP initialization and makes protocol failures reproducible. |
| 6 | `doctor` performs `initialize`, `tools/list`, and one live `get_objects_summary` call. It returns a versioned JSON report with stable status and error codes. | A running TCP port is insufficient evidence; a real scene call proves the complete path works. |
| 7 | `snapshot` is read-only and produces a versioned manifest containing scene/object hierarchy, active object and mode, object transforms, dimensions, visibility, and a deterministic source fingerprint. | Later geometry work can reject stale artifacts without rediscovering the scene through an LLM. |
| 8 | Snapshot data is compact metadata in v1. Full mesh export and geometry analysis remain outside this plan. | Export needs its own portable artifact contract and belongs with the FDM-cutting subsystem. |
| 9 | Skills call the CLIs and read their structured output. They do not inline Python, calculate state, reinterpret an invalid script result, or call destructive MCP tools. | Deterministic behavior stays testable and the model remains responsible only for intent, choosing a target, and communicating findings. |
| 10 | There are no plan-specific lifecycle hooks, custom executors, or model/effort overrides. Existing global `after_plan` and `after_work` review hooks remain in force. | The work fits the repository's normal deterministic test and review lifecycle. |
| 11 | The next plan is `blender-fdm-print-prep`, with `2026-09-08-blender-mcp-foundation` as a prerequisite for `newton:work`. It will establish the exact K2 profile, physical scale, slicing parameters, cuts, connectors, and delivery artifacts. | Printer-specific geometry and FDM choices must not be mixed into bridge reliability. |

## Contracts

### BridgeProfileV1

`scripts/lib/profile.ts` owns parsing and validation of a profile supplied by
an explicit `--profile <path>` argument. A valid profile has:

```ts
interface BridgeProfileV1 {
  schemaVersion: 1;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
  startupTimeoutMs: number;
  toolTimeoutMs: number;
}
```

The parser rejects unknown top-level keys, empty commands, non-string argument
or environment values, inherited shell strings, timeouts outside documented
bounds, and values that look like secret-bearing names. A profile is a local
user artifact and is never committed by this plugin.

### `blender-doctor`

`scripts/doctor.ts --profile <path>` uses `BridgeProfileV1` and emits exactly
one `DoctorReportV1` JSON value to stdout. Its success path validates the MCP
server's initialization response, tool list, and one `get_objects_summary`
result. Failures use documented stable codes such as `profile_invalid`,
`bridge_start_failed`, `initialize_failed`, `required_tool_missing`,
`scene_read_failed`, and `timeout`; raw child-process output stays on stderr
and is not inserted into a skill response.

### `blender-snapshot`

`scripts/snapshot.ts --profile <path> --output <directory>` creates only the
requested output directory and writes `scene-snapshot.v1.json`. It obtains
scene hierarchy via `get_objects_summary`, then details for each visible mesh
through `get_object_detail_summary`. The artifact includes its own schema
version, capture time, validated doctor/server identity, scene name, workspace,
active object/mode, collection hierarchy, object summaries, mesh transforms,
reported dimensions, visibility, and a SHA-256 fingerprint over canonicalized
metadata. The same input order produces the same fingerprint. It never calls
`execute_blender_code`, a render tool, a navigation tool, or a write tool.

### Skills

- `blender:setup` runs `blender-doctor`, turns stable report codes into concise
  user guidance, and may create a profile template only when the user asks to
  configure the bridge.
- `blender:scene` runs doctor before snapshot, presents the artifact path and
  source fingerprint, and stops if the chosen target is ambiguous. It is
  inspection-only.

## Architecture

```mermaid
flowchart LR
  U[User request] --> S[blender:setup or blender:scene]
  S --> C[Deterministic TypeScript CLI]
  C --> P[Validated BridgeProfileV1]
  C --> R[stdio JSON-RPC session]
  R --> B[Official Blender MCP bridge]
  B --> A[Official Blender Lab add-on]
  A --> X[Running Blender scene]
  C --> D[DoctorReportV1 or scene-snapshot.v1.json]
  D --> S
```

## Verification strategy

- Unit tests cover profile validation, JSON-RPC framing and request matching,
  session timeouts/cleanup, tool-contract validation, doctor status mapping,
  canonical snapshot serialization, and fingerprint stability.
- Integration tests run the CLIs against a deterministic fake stdio MCP bridge
  that exercises successful initialization, missing tools, malformed replies,
  timeouts, and a live scene response. They never require Blender in CI.
- Manual acceptance uses the official Blender Lab bridge and proves success only
  after `doctor` makes a real `get_objects_summary` call and `snapshot` writes
  an artifact from the current scene.
- `npm run validate` and `npm test` are required before the work phase finishes.

## Task dependency order

| # | Slug | Requires | Files touched |
| --- | --- | --- | --- |
| 001 | plugin-contract | — | `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`, `plugins/blender/.claude-plugin/plugin.json`, `plugins/blender/.codex-plugin/plugin.json`, `plugins/blender/plugin.yaml`, `plugins/blender/tests/plugin-contract.test.ts` |
| 002 | profile-jsonrpc | 001 | `plugins/blender/scripts/lib/profile.ts`, `plugins/blender/scripts/lib/jsonrpc.ts`, `plugins/blender/tests/profile.test.ts`, `plugins/blender/tests/jsonrpc.test.ts` |
| 003 | stdio-session | 002 | `plugins/blender/scripts/lib/session.ts`, `plugins/blender/scripts/lib/tool-contracts.ts`, `plugins/blender/tests/session.test.ts`, `plugins/blender/tests/tool-contracts.test.ts` |
| 004 | bridge-doctor | 003 | `plugins/blender/scripts/doctor.ts`, `plugins/blender/tests/doctor.test.ts` |
| 005 | scene-snapshot | 003 | `plugins/blender/scripts/lib/snapshot.ts`, `plugins/blender/scripts/snapshot.ts`, `plugins/blender/tests/snapshot.test.ts` |
| 006 | skill-orchestration | 004, 005 | `plugins/blender/.codex-plugin/plugin.json`, `plugins/blender/plugin.yaml`, `plugins/blender/tests/plugin-contract.test.ts`, `plugins/blender/skills/setup/SKILL.md`, `plugins/blender/skills/setup/references/windows-wsl.md`, `plugins/blender/skills/scene/SKILL.md`, `plugins/blender/README.md`, `plugins/blender/tests/cli-integration.test.ts` |

The dependency graph has no same-wave file overlap: 001 → 002 → 003 →
{004, 005} → 006. Each task is expected to stay within the configured 20 KB
warning size budget.

## Sources consulted

- [Official Blender MCP Server](https://www.blender.org/lab/mcp-server/) confirms the Blender Lab add-on is required to interact with a running Blender session.
- [Official Creality K2 documentation](https://wiki.creality.com/products/fully-enclosed/k2/%E5%A4%9A%E8%AF%AD%E7%A7%8D%E8%AF%B4%E6%98%8E%E4%B9%A6/k2-sm-001_%E8%AF%B4%E6%98%8E%E4%B9%A6%28%E8%8B%B1%E6%96%87%29.pdf) identifies the K2 as an FFF printer; its exact nozzle, material, and size profile will be confirmed in the next plan rather than assumed here.
