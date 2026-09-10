---
task: 6
slug: skill-orchestration
requires: [4, 5]
status: done
files:
  - plugins/blender/.codex-plugin/plugin.json
  - plugins/blender/plugin.yaml
  - plugins/blender/tests/plugin-contract.test.ts
  - plugins/blender/skills/setup/SKILL.md
  - plugins/blender/skills/setup/references/windows-wsl.md
  - plugins/blender/skills/scene/SKILL.md
  - plugins/blender/README.md
  - plugins/blender/tests/cli-integration.test.ts
---

# Task Six — Skill orchestration

Read `000-overview.md`, `004-bridge-doctor.md`, and
`005-scene-snapshot.md` first.

Expose the completed deterministic CLIs through two small, beginner-facing
skills. The skills route user intent, invoke the fixed commands, inspect only
their structured results, and communicate evidence. They must not replace any
protocol, geometry, profile-validation, or fingerprinting logic with model
reasoning.

## Interfaces

This task consumes the completed command contracts without modifying either
command or its dependencies:

```ts
// plugins/blender/scripts/doctor.ts
export type DoctorErrorCode =
  | 'profile_invalid'
  | 'bridge_start_failed'
  | 'initialize_failed'
  | 'required_tool_missing'
  | 'scene_read_failed'
  | 'timeout';

export type DoctorReportV1 =
  | {
      schemaVersion: 1;
      status: 'ok';
      code: 'ok';
      server: { name: string; version?: string };
      sceneRead: true;
    }
  | { schemaVersion: 1; status: 'error'; code: DoctorErrorCode };

// CLI: node <plugin-root>/scripts/doctor.ts --profile <path>
// stdout: exactly one JSON-serialized DoctorReportV1 line

// plugins/blender/scripts/snapshot.ts
export interface SnapshotCommandResultV1 {
  schemaVersion: 1;
  artifactPath: string;
  sourceFingerprint: string;
}

export function runSnapshotCommand(
  argv: readonly string[],
  dependencies?: SnapshotCommandDependenciesV1,
): Promise<number>;

// CLI: node <plugin-root>/scripts/snapshot.ts --profile <path> --output <directory>
// stdout on exit 0: exactly one JSON-serialized SnapshotCommandResultV1 line

// plugins/blender/scripts/lib/snapshot.ts
export const SCENE_SNAPSHOT_FILENAME = 'scene-snapshot.v1.json';
export const SCENE_SNAPSHOT_SCHEMA_VERSION = 1;
export interface SceneSnapshotV1 extends SceneSnapshotSourceV1 {
  capturedAt: string;
  sourceFingerprint: string;
}
```

`blender:setup` consumes an explicit profile path and one
`DoctorReportV1`. `blender:scene` consumes an explicit profile path, an
explicit output directory, a successful `DoctorReportV1`, one
`SnapshotCommandResultV1`, and the resulting `SceneSnapshotV1` artifact.
Neither skill calls an MCP tool itself or reconstructs a fingerprint.

Task 001's metadata is immutable here: the Claude manifest and both marketplace
entries remain unchanged. After the two skill directories exist, this task adds
only `"skills": "./skills/"` to the existing Codex manifest and adds exactly
`./skills/setup` and `./skills/scene` to the existing Hermes `skills` list.
All other shared metadata and the Codex `interface` object remain byte-for-byte
equivalent to Task 001's contract.

## Steps

- [ ] **Step 1: Write the failing CLI-and-skill integration test**

  Create `plugins/blender/tests/cli-integration.test.ts`. Resolve the repository
  root from `import.meta.url`; do not depend on the current working directory.
  Use only Node built-ins and the existing `yaml` development dependency. Keep
  every fake and every temporary file inside a fresh `mkdtempSync` directory,
  then remove that directory in `finally`.

  The first subtest must assert all eight task-owned paths exist, parse the
  Codex JSON manifest and Hermes YAML manifest, and assert the Codex manifest's
  `skills` property is exactly `"./skills/"` and the Hermes `skills` property
  is exactly `["./skills/setup", "./skills/scene"]`. It must also assert that
  `setup/SKILL.md` and `scene/SKILL.md` each contain a nonempty frontmatter
  `name`, `description`, `model`, `effort`, `allowed-tools`, and `metadata`
  block; the names must be `setup` and `scene`. Read the setup reference from
  the skill test and assert it contains the terms `Windows`, `WSL`, and
  `stdio`, without putting machine-specific paths in the assertion or source.

  Add static safety assertions over both skill files: neither may contain
  `execute_blender_code`, `bpy`, a `tools/call` or `callTool(` invocation, a
  shell-pipe operator, `eval`, `python`, `npm install`, or a hard-coded Windows
  drive path. Assert that both name their required CLI and both require an
  explicit user-supplied profile path; assert that setup requires explicit user
  authorization before profile creation or any configuration change; assert
  that scene runs doctor before snapshot, requires an explicit output directory,
  and states that the snapshot workflow is read-only for Blender.

  Add an end-to-end subtest using a deterministic temporary Node stdio fake
  bridge. Launch it only through a profile whose `command` is `process.execPath`
  and whose `args` contain the fake bridge's temporary path. The fake accepts
  only the protocol sequence required by the two production CLIs and returns
  literal responses for `initialize`, `tools/list`, `get_objects_summary`, and
  `get_object_detail_summary`. Its summary must contain one visible mesh with
  complete, finite metadata; its detail response must match that mesh. It must
  reject any unplanned tool or request so the test proves no hidden MCP call
  occurred.

  Spawn the real `scripts/doctor.ts` and `scripts/snapshot.ts` with
  `process.execPath`, separate argument-array entries, and no shell. Assert the
  doctor process exits `0`, stdout is one newline-terminated JSON line, and
  parses as the exact successful `DoctorReportV1` shape. Assert the snapshot
  process exits `0`, stdout is one newline-terminated JSON line, and parses as
  a `SnapshotCommandResultV1` whose `schemaVersion` is `1`, whose
  `artifactPath` is `<output>/scene-snapshot.v1.json`, and whose
  `sourceFingerprint` is a 64-character lowercase hexadecimal string. Parse
  that exact artifact and assert its schema version and fingerprint agree with
  the CLI result. Do not calculate a replacement fingerprint and do not launch
  Blender in this test.

  Add two redaction checks: run doctor with an invalid temporary profile whose
  contents include `integration-fake-secret`, and run snapshot with a missing
  required option. Both must exit nonzero, must not write a successful JSON
  value to stdout, and must not expose `integration-fake-secret`, the temporary
  profile path, child stderr, or a stack trace. The test must not call a real
  Blender executable, socket, or configured user bridge.

- [ ] **Step 2: Run the focused test and confirm the expected failure**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/cli-integration.test.ts
  ```

  Expected output: exit code `1` and the first subtest reports
  `missing plugins/blender/skills/setup/SKILL.md`. The failure occurs before a
  temporary bridge process is started. Do not weaken the existence assertion
  to accept the missing skill directories.

- [ ] **Step 3: Write the bounded Windows/WSL reference**

  Create `plugins/blender/skills/setup/references/windows-wsl.md` as a concise,
  on-demand reference for `blender:setup`. It must explain, in beginner-safe
  language, that the official Blender Lab add-on runs inside the Windows
  Blender session; its localhost socket is an internal TCP connection; and the
  plugin's doctor starts the already configured official stdio bridge from the
  explicit JSON profile. It must state that a listening port is not proof of a
  usable setup: only an `ok` doctor report with `sceneRead: true` proves the
  complete path reached a live `get_objects_summary` call.

  Include the `BridgeProfileV1` field names, allowed non-secret inputs, and the
  documented 1,000–60,000 ms timeout range. Do not include a real absolute
  path, an executable download link, an API key, a credential-bearing
  environment variable, a bridge installation command, or instructions that
  modify Blender. State that creation or editing of a profile and any Blender
  or Codex configuration change requires the user's explicit authorization
  first. The reference is explanatory only; it must not contain a shell command
  or Python/Blender code.

- [ ] **Step 4: Write the `blender:setup` routing skill**

  Create `plugins/blender/skills/setup/SKILL.md` with complete YAML frontmatter
  using `name: setup`, a narrow setup/diagnosis description, `model: sonnet`,
  `effort: medium`, `allowed-tools: Read, Bash`, and author/date metadata that
  follows the repository convention. Its body must use the Windows/WSL
  reference only when the user needs Windows/WSL configuration context.

  The skill must accept diagnosis of an already configured bridge only when the
  user supplies a profile path. It runs exactly this fixed command with the
  supplied path as a separate argument:

  ```bash
  node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.ts" --profile "<user-profile-path>"
  ```

  It parses one `DoctorReportV1` from stdout and bases all connection claims on
  that object alone. For `status: ok`, it may report the validated server name,
  optional server version, and that a live scene summary was proven. For each
  stable error code, it gives concise next guidance without relaying stderr,
  raw profiles, exception text, paths, credentials, or invented scene state.
  It must stop after a nonzero command result or malformed report; it must not
  retry, probe a port, use an MCP client, or declare the bridge functional.

  When a user asks to configure the bridge, the skill first asks for explicit
  authorization before creating a profile or changing any configuration. Until
  that authorization is supplied, it may explain the profile fields using the
  reference but cannot write a file or change Blender, Codex, or the bridge.
  This task does not add an installer, profile writer, or automatic
  configuration path. The skill must not create a profile merely because it is
  missing and must never inline Blender Python.

- [ ] **Step 5: Write the `blender:scene` routing skill**

  Create `plugins/blender/skills/scene/SKILL.md` with complete YAML frontmatter
  using `name: scene`, a read-only scene-inspection description, `model:
  sonnet`, `effort: medium`, `allowed-tools: Read, Bash`, and the same
  repository-convention author/date metadata.

  Require the user to provide both a bridge-profile path and an output
  directory. If the user asks about a particular object but does not identify
  it unambiguously, stop and ask them to identify the target; never infer a
  target from object names or geometry. First run the fixed doctor command from
  Step 4 and stop unless its sole parsed report is the successful
  `DoctorReportV1` shape. Then run exactly this fixed snapshot command with
  user-supplied values as separate arguments:

  ```bash
  node "${CLAUDE_PLUGIN_ROOT}/scripts/snapshot.ts" --profile "<user-profile-path>" --output "<user-output-directory>"
  ```

  On exit `0`, parse only the single `SnapshotCommandResultV1` line, read the
  named artifact, and use the `SceneSnapshotV1` schema plus its supplied
  `sourceFingerprint` to report the captured facts and artifact path. Do not
  recompute, shorten, or invent a fingerprint. Do not make any connectivity,
  active-object, unit, mesh-count, bound, visibility, or hierarchy claim before
  a valid doctor report and valid snapshot artifact are available. On a
  malformed result, missing artifact, nonzero exit, or invalid artifact, stop
  with the stable command outcome and no raw child output.

  The skill must describe the snapshot as read-only for Blender. It may create
  only the requested snapshot output through the deterministic CLI; it must not
  save, render, navigate, edit, cut, export geometry, call MCP itself, execute
  Blender code, or give print, K2, FDM, connector, support, slicer, STL, 3MF,
  or G-code advice.

- [ ] **Step 6: Register the finished skill directories in both supported manifests**

  Only after both `plugins/blender/skills/setup/SKILL.md` and
  `plugins/blender/skills/scene/SKILL.md` exist, update
  `plugins/blender/.codex-plugin/plugin.json` and `plugins/blender/plugin.yaml`.
  Preserve every Task 001 field and value, including the complete Codex
  `interface` object and all shared identity metadata. Add the Codex top-level
  property:

  ```json
  "skills": "./skills/"
  ```

  Add this Hermes manifest section after the existing standalone identity
  fields:

  ```yaml
  skills:
    - ./skills/setup
    - ./skills/scene
  ```

  Do not edit `.claude-plugin/plugin.json`, either marketplace manifest, a
  version number, the plugin description, capabilities, or any MCP-server
  configuration. Claude discovers the created skill directories by convention.

- [ ] **Step 7: Update the Codex manifest contract assertion**

  After the skill directories exist and Step 6 has registered them in both
  manifests, update `plugins/blender/tests/plugin-contract.test.ts`. Its Codex
  manifest assertion must expect the existing contract plus the top-level
  field:

  ```ts
  skills: './skills/',
  ```

  This task owns that assertion because it adds the field. Preserve every
  other Task 001 contract assertion.

- [ ] **Step 8: Write the plugin README**

  Create `plugins/blender/README.md`. Explain the two available skills in
  plain language: `blender:setup` diagnoses an existing bridge with one live
  scene read, and `blender:scene` captures a compact, read-only scene metadata
  artifact. Document the profile as a user-owned local JSON file and show only
  the two fixed CLI invocation forms from this task, using placeholder paths.
  State the doctor success evidence and the snapshot artifact filename and
  fingerprint. Link to `skills/setup/references/windows-wsl.md` for Windows/WSL
  context.

  Include a short safety boundary: this version neither installs nor configures
  Blender, changes a scene, exports geometry, nor performs FDM preparation.
  State that profile creation/configuration requires explicit user
  authorization. Keep the K2 and all printer-specific decisions out of the
  README.

- [ ] **Step 9: Run the focused integration test and confirm it passes**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/cli-integration.test.ts
  ```

  Expected output: exit code `0`. Manifest registration, skill metadata and
  safety assertions, the temporary fake-bridge doctor run, the read-only
  snapshot artifact run, and both redaction cases pass without a running
  Blender instance.

- [ ] **Step 10: Run repository verification**

  Run from the repository root:

  ```bash
  npm test
  npm run validate
  ```

  Expected output: both commands exit `0`. The test suite keeps the required
  95% line/function coverage over discovered `plugins/*/scripts/lib/**`, and
  marketplace validation ends with `All manifests valid.` including the Codex
  skills link and Hermes skill-list paths.

- [ ] **Step 11: Inspect the staged scope**

  Run from the repository root:

  ```bash
  git status --short
  ```

  Expected output: changes only to the eight paths in this task's frontmatter.
  Stop and report an overlapping existing user change; do not replace it.

- [ ] **Step 12: Commit the verified skill orchestration**

  Stage only this task's eight files and create one commit:

  ```bash
  git add plugins/blender/.codex-plugin/plugin.json plugins/blender/plugin.yaml plugins/blender/tests/plugin-contract.test.ts plugins/blender/skills/setup/SKILL.md plugins/blender/skills/setup/references/windows-wsl.md plugins/blender/skills/scene/SKILL.md plugins/blender/README.md plugins/blender/tests/cli-integration.test.ts
  git commit -m "feat(blender): add setup and scene skills"
  ```

  Expected output: the commit succeeds and reports only the staged
  skill-orchestration files. The plugin then exposes two registered skills over
  the deterministic doctor and snapshot commands, ready for a later FDM plan.
