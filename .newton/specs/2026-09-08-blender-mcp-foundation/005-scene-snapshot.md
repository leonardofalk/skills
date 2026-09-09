---
task: 5
slug: scene-snapshot
requires: [3]
status: pending
files:
  - plugins/blender/scripts/lib/snapshot.ts
  - plugins/blender/scripts/snapshot.ts
  - plugins/blender/tests/snapshot.test.ts
---

# Task Five — Read-only deterministic scene snapshot

Read `000-overview.md` and `003-stdio-session.md` first.

Create the one read-only scene artifact consumed by Task 006. Version 1 is
compact: it records scene hierarchy and active state, object visibility, and,
only for visible mesh objects, their transforms and reported dimensions. It
does not record Blender unit settings, mesh vertex/edge/polygon counts,
world-space bounds, mesh data, or a `.blend` copy or export.

## Interfaces

This task consumes Task 003's exact session and tool-contract APIs. It must not
create a second MCP client, loosen a validated tool contract, or launch a
process except through `openMcpSession`.

```ts
import type { BridgeProfileV1 } from './profile.ts';
import { openMcpSession, type McpSessionV1 } from './session.ts';
import {
  SNAPSHOT_REQUIRED_TOOLS,
  requireTools,
  parseToolCallResult,
  readToolPayload,
} from './tool-contracts.ts';
```

`plugins/blender/scripts/lib/snapshot.ts` exports this complete artifact
contract. Task 006 consumes it in its CLI integration test and its
`blender:scene` instructions:

```ts
export const SCENE_SNAPSHOT_FILENAME = 'scene-snapshot.v1.json';
export const SCENE_SNAPSHOT_SCHEMA_VERSION = 1;

export interface SnapshotServerIdentityV1 {
  protocolVersion: string;
  name: string;
  version?: string;
}

export interface SnapshotTransformV1 {
  location: readonly [number, number, number];
  rotation: readonly [number, number, number];
  scale: readonly [number, number, number];
}

export interface SnapshotObjectVisibilityV1 {
  visible: boolean;
  hideViewport: boolean;
  hideRender?: boolean;
  hideGet?: boolean;
}

export interface SnapshotCollectionV1 {
  path: string;
  parentPath?: string;
  excluded: boolean;
  hideViewport: boolean;
  objectNames: readonly string[];
}

export interface SnapshotObjectV1 {
  name: string;
  type: string;
  parentName?: string;
  collectionPaths: readonly string[];
  visibility: SnapshotObjectVisibilityV1;
  transform?: SnapshotTransformV1;
  dimensions?: readonly [number, number, number];
}

export interface SceneSnapshotSourceV1 {
  schemaVersion: typeof SCENE_SNAPSHOT_SCHEMA_VERSION;
  server: SnapshotServerIdentityV1;
  scene: {
    name: string;
    workspace: string;
    activeObject?: string;
    mode: string;
    collections: readonly SnapshotCollectionV1[];
    objects: readonly SnapshotObjectV1[];
  };
}

export interface SceneSnapshotV1 extends SceneSnapshotSourceV1 {
  capturedAt: string;
  sourceFingerprint: string;
}

export type SnapshotErrorCode =
  | 'snapshot_summary_invalid'
  | 'snapshot_detail_invalid'
  | 'snapshot_output_invalid'
  | 'snapshot_write_failed';

export class SnapshotError extends Error {
  readonly code: SnapshotErrorCode;
}

export function canonicalizeSnapshotSource(source: SceneSnapshotSourceV1): string;
export function fingerprintSnapshotSource(source: SceneSnapshotSourceV1): string;
export function createSceneSnapshot(
  source: SceneSnapshotSourceV1,
  capturedAt: Date,
): SceneSnapshotV1;
export function captureSceneSnapshot(
  session: McpSessionV1,
  capturedAt: Date,
): Promise<SceneSnapshotV1>;
export function writeSceneSnapshot(
  outputDirectory: string,
  snapshot: SceneSnapshotV1,
): string;
```

`SceneSnapshotV1` is compact metadata, not geometry. `sourceFingerprint` is
the lowercase hexadecimal SHA-256 digest of the UTF-8 bytes from
`canonicalizeSnapshotSource(source)`. The canonical source excludes
`capturedAt` and `sourceFingerprint`, sorts object records by `name`,
collection records by `path`, and every collection membership and object
collection-path list lexicographically. Its recursive JSON serializer emits
object keys in lexicographic order, rejects non-finite numbers, and never uses
locale-aware sorting. Equivalent bridge responses in different order therefore
have the same fingerprint.

### Exact bridge payload adapters

Adapters receive Task 003's `parseToolCallResult` result and
`readToolPayload` value. They do not decode a second JSON representation or
accept an alternate envelope. They copy only required values below into fresh,
frozen artifact values. Additive unused properties may be ignored. A missing
or malformed required property is an error even if a similar additive property
is present. Adapter failures throw a generic `SnapshotError` without raw
payload, tool text, or caught-error message.

`get_objects_summary` accepts only this wrapped payload:

```ts
{
  status: 'ok',
  result: {
    status: 'ok',
    scene_name: string,
    active_workspace: string,
    active_object: string | null,
    object_mode: string,
    camera_object: string | null,
    collections: CollectionNode[],
  },
}

interface CollectionNode {
  name: string;
  exclude: boolean;
  hide_viewport: boolean;
  objects: SummaryObject[];
  children: CollectionNode[];
}

interface SummaryObject {
  name: string;
  type: string;
  parent: string | null;
  data_name: string | null;
  selected: boolean;
  visible: boolean;
  hide_viewport: boolean;
}
```

All named strings must be strings; `scene_name`, `active_workspace`,
`object_mode`, collection name, object name, and type must be non-empty after
trimming and contain no CR or LF. `active_object`, `camera_object`,
`parent`, and `data_name` are either `null` or strings with the same
no-CR/LF rule. `selected`, `visible`, `hide_viewport`, and `exclude`
are booleans. `camera_object`, `data_name`, and `selected` are validated
but intentionally do not become v1 artifact fields.

The collection adapter recursively creates deterministic root-to-leaf paths: a
root is its name and a child is `<parent>/<name>`. A duplicate collection path
or duplicate object name is invalid. Object names are the global v1 identity
because detail requests use their name, so a summary object appears once in the
tree. The adapter records its collection path and assigns that collection path
to its `SnapshotObjectV1`. v1 deliberately rejects linked objects repeated
in multiple collections instead of merging ambiguous summary rows. It rejects
a non-null object parent that is not a summary object identity and an active
object absent from the summary. It does not infer collection membership,
visibility, or active state.

`get_object_detail_summary` accepts only this wrapped payload, once for each
qualifying summary object:

```ts
{
  status: 'ok',
  result: {
    status: 'ok',
    name: string,
    type: string,
    location: [number, number, number],
    rotation: [number, number, number],
    scale: [number, number, number],
    dimensions: [number, number, number],
    parent: string | null,
    children: string[],
    modifiers: unknown[],
    constraints: unknown[],
    materials: unknown[],
    visibility: {
      hide_viewport: boolean,
      hide_render: boolean,
      hide_get: boolean,
    },
    data_name: string | null,
    collections: string[],
    message: string | null,
  },
}
```

Every stated property is required and must have its stated primitive or array
shape. `name` and `type` use the summary string rule. Each numeric vector
has exactly three finite numbers. Each string array contains only valid
no-CR/LF strings; `modifiers`, `constraints`, and `materials` must be
arrays but their members are ignored. `parent`, `data_name`, and `message`
are `null` or valid strings. Validate `children`, `collections`, and
ignored fields but do not copy them into v1.

The requested visible mesh's detail `name` and `type` must exactly equal
its summary `name` and `type`; the summary type that qualifies is exactly
`MESH`. Its `parent` and `visibility.hide_viewport` must match the
summary. A mismatch is `snapshot_detail_invalid`. Do not compare or derive a
world transform, bounds, mesh count, or unit conversion. Detail
`hide_render` and `hide_get` augment that visible mesh's visibility;
transform and reported dimensions come directly from the corresponding detail
vectors.

### Artifact mapping and capture order

Every accepted collection becomes a `SnapshotCollectionV1` with deterministic
`path`, optional `parentPath`, `excluded` from `exclude`,
`hideViewport` from `hide_viewport`, and sorted `objectNames`. Every
summary object becomes a `SnapshotObjectV1` with name, type, optional parent
name, sorted collection paths, and visibility copied from `visible` and
`hide_viewport`. Only a summary object with `visible === true` and
`type === 'MESH'` receives transform and dimensions from a matching detail
response. No other object receives detail-derived fields.

`captureSceneSnapshot` has one permitted live-MCP sequence:

1. `session.initialize()` obtains `protocolVersion` and `serverInfo`.
2. `session.listTools()`, followed by
   `requireTools(tools, SNAPSHOT_REQUIRED_TOOLS)`, validates the required
   capabilities.
3. `session.callTool('get_objects_summary', {})`, followed by
   `parseToolCallResult` and `readToolPayload`, then the strict summary
   adapter.
4. One `session.callTool('get_object_detail_summary', { name })` for every
   visible summary object whose type is exactly `MESH`, in ascending
   object-name order. Each result passes `parseToolCallResult` and
   `readToolPayload`, then the strict detail adapter, before the next request.

It must never call `execute_blender_code`, a render, navigation, or write
tool, or `get_object_detail_summary` for a hidden or non-mesh object. Missing
or malformed summary data, duplicate object or collection identities, and all
summary-adapter violations throw
`SnapshotError('snapshot_summary_invalid')`. Malformed detail data, non-finite
detail coordinates or dimensions, and identity, parent, or visibility
disagreement throw `SnapshotError('snapshot_detail_invalid')`. These errors
have a stable generic message containing no raw remote content.

Use the initialized server result to fill `SnapshotServerIdentityV1`. The
source includes scene name, workspace, optional active-object name, mode,
collections, and objects. Do not import Task 004 or a Doctor report: Task 004
is not a dependency.

### CLI and artifact safety

`plugins/blender/scripts/snapshot.ts` is the sole command entry point. It
requires exactly `--profile <path> --output <directory>` and rejects missing,
duplicate, unknown, or value-less options before starting the bridge. It loads
the profile with `loadBridgeProfile`, opens one session with
`openMcpSession`, captures once, writes
`<directory>/scene-snapshot.v1.json`, closes the session on every path, and
emits exactly one JSON object on stdout on success:

```ts
export interface SnapshotCommandResultV1 {
  schemaVersion: 1;
  artifactPath: string;
  sourceFingerprint: string;
}
```

The command creates only the caller's requested output directory and only
after successful capture. `writeSceneSnapshot` validates the complete
snapshot, including ISO-valid `capturedAt` and a fingerprint matching the
canonical source, then creates the requested directory recursively and writes
precisely `SCENE_SNAPSHOT_FILENAME` as two-space UTF-8 JSON with a trailing
newline. It rejects an output path that already exists as a non-directory,
uses no temporary file or directory elsewhere, and never removes, renames, or
overwrites another caller file.

For deterministic unit testing, the command module exports this runner seam;
the executable bottom-level call passes real dependencies:

```ts
export interface SnapshotCommandDependenciesV1 {
  loadProfile(path: string): BridgeProfileV1;
  openSession(profile: BridgeProfileV1): Promise<McpSessionV1>;
  now(): Date;
  writeStdout(line: string): void;
  writeStderr(line: string): void;
}

export function runSnapshotCommand(
  argv: readonly string[],
  dependencies?: SnapshotCommandDependenciesV1,
): Promise<number>;
```

On success write one newline-terminated `SnapshotCommandResultV1` and return
`0`. Once a session opens, close it in a `finally` path. On failure, map a
known Task 002 `ProfileError`, Task 003 `McpSessionError` or
`ToolContractError`, or `SnapshotError` to its `.code`; map any other
failure to `snapshot_write_failed`. Write exactly
`snapshot failed: <code>\n` to stderr, emit no JSON success value to stdout,
and return `1`. The executable sets `process.exitCode`; it must not call
`process.exit()` or expose a path, profile value, child stderr, raw MCP
payload, caught exception message, or stack trace.

Task 006 invokes `scripts/snapshot.ts` with the two flags, consumes the
one-line `SnapshotCommandResultV1`, and reads only the exported artifact
schema and `sourceFingerprint`; it must not recreate fingerprinting or call
MCP tools from a skill.

## Steps

- [ ] **Step 1: Write failing deterministic snapshot tests**

  Create `plugins/blender/tests/snapshot.test.ts`. Keep every fake in this
  test file: use an `McpSessionV1` test double with recorded method calls,
  fixed initialize/list-tool responses, and tool payloads returned as one JSON
  text block. Import the library contract and `runSnapshotCommand` from the
  two task-owned source files. Do not start Blender, a shell, or a real stdio
  bridge.

  Test `canonicalizeSnapshotSource`, `fingerprintSnapshotSource`, and
  `createSceneSnapshot` with semantically identical valid source values whose
  objects, collections, membership arrays, collection-path arrays, and object
  key insertion order differ. Assert byte-identical canonical JSON, a
  64-character lowercase hexadecimal fingerprint, equal fingerprints, sorted
  artifact arrays, and different `capturedAt` values with the same
  fingerprint. Assert a `NaN` transform or dimension throws
  `SnapshotError('snapshot_output_invalid')` without numeric input or a
  serialized payload in the message.

  Build one valid exact summary wrapper with a visible mesh `Alpha`, hidden
  mesh `Hidden`, visible light `Key`, and a reverse-lexical collection
  hierarchy. Include all required scene/workspace, active-object/mode, camera,
  parent, data-name, selection, and visibility properties. Provide one complete
  valid detail wrapper only for `Alpha`. Assert the call sequence is
  `initialize`, `listTools`, `get_objects_summary`, then
  `get_object_detail_summary` with `{ name: 'Alpha' }`; no detail request
  occurs for `Hidden` or `Key`. Assert sorted hierarchy, active state,
  server identity, Alpha transform, dimensions, and visibility. Assert the
  artifact contains no unit, mesh-count, or world-bounds property.

  In separate subtests, assert a missing `SNAPSHOT_REQUIRED_TOOLS` member
  prevents every scene call; malformed summary wrapper/property, duplicate
  object name, duplicate collection path, unknown summary parent, invalid
  active object, malformed detail wrapper/property, non-finite detail
  coordinate, and detail name/type/parent/visibility disagreement fail with
  the documented generic `SnapshotError` code without raw tool text. Inspect
  recorded names and fail if any forbidden tool name appears.

  Use a temporary parent directory for command tests. With injected profile,
  session, fixed `now`, and stdout/stderr collectors, assert
  `runSnapshotCommand(['--profile', profilePath, '--output', outputPath], deps)`
  returns `0`, creates exactly `outputPath`, writes only
  `scene-snapshot.v1.json`, returns a newline-terminated one-line JSON result,
  and writes an artifact whose `sourceFingerprint` matches the result. Assert
  missing, duplicate, and unknown flags; a pre-existing output file;
  profile-load failure; and capture failure return `1`, write one stable code
  to stderr, emit no success JSON, close an opened session, and leave a
  previously nonexistent output directory absent after capture failure.

- [ ] **Step 2: Run the focused test and confirm the expected failure**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/snapshot.test.ts
  ```

  Expected output: exit code `1` with `ERR_MODULE_NOT_FOUND` for
  `plugins/blender/scripts/lib/snapshot.ts`. The test fails before opening a
  fake or real bridge.

- [ ] **Step 3: Implement the snapshot artifact library**

  Create `plugins/blender/scripts/lib/snapshot.ts` with exactly the exports in
  **Interfaces**. Use `node:crypto`'s `createHash('sha256')`,
  `node:fs`'s synchronous directory/file primitives, and `node:path` only.
  Do not add a dependency, invoke a shell, export geometry, or depend on
  Blender.

  Implement strict summary/detail adapters exactly as above. Copy primitive
  values into declared snapshot types and freeze every returned array and
  object. Use `Object.is` and `Number.isFinite` to reject invalid numbers
  before canonicalizing. Sort only through explicit Unicode code-unit
  comparisons (`a < b ? -1 : a > b ? 1 : 0`), build fresh sorted arrays, and
  never mutate decoded MCP payloads.

  `captureSceneSnapshot` uses Task 003 helpers exactly as described, calls
  only the permitted sequence, and awaits each operation before the next. It
  throws documented generic `SnapshotError` values for adapter/output
  validation; Task 003's `McpSessionError` and `ToolContractError` retain
  their established codes for CLI mapping. Do not import Task 004 or infer
  absent data.

  Implement `writeSceneSnapshot` so validation precedes directory creation,
  only the requested directory is created recursively, and the one named
  artifact is written. Reject invalid snapshots and existing non-directory
  output paths without a sibling path. Do not overwrite any file other than
  the named artifact in the requested directory.

- [ ] **Step 4: Implement the narrow snapshot CLI**

  Create `plugins/blender/scripts/snapshot.ts`. Implement the exact
  `SnapshotCommandDependenciesV1` and `runSnapshotCommand` interfaces above,
  with defaults from Task 002's `loadBridgeProfile`, Task 003's
  `openMcpSession`, `new Date()`, and process stdout/stderr writers.

  Parse `argv` as pairs, accepting exactly one `--profile` and one
  `--output`. On valid input load the profile, open one session, capture once,
  write the artifact, serialize one newline-terminated
  `SnapshotCommandResultV1`, and return `0`. Close an opened session in
  `finally`. On failure use **CLI and artifact safety**'s code mapping and
  redaction rules; do not print diagnostics to stdout.

- [ ] **Step 5: Run the focused snapshot tests and confirm they pass**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/snapshot.test.ts
  ```

  Expected output: exit code `0`; canonicalization, fingerprint, wrapper,
  permitted-tool, malformed-payload, artifact-write, argument, cleanup, and
  redaction subtests pass without starting Blender.

- [ ] **Step 6: Run repository verification**

  Run from the repository root:

  ```bash
  npm test
  npm run validate
  ```

  Expected output: both commands exit `0`; the test run meets the repository
  95% line/function coverage requirement for the added snapshot library, and
  marketplace validation ends with `All manifests valid.`

- [ ] **Step 7: Inspect the staged scope**

  Run from the repository root:

  ```bash
  git status --short
  ```

  Expected output: this task changes only the three paths in its frontmatter.
  Stop and report an overlapping existing user change instead of replacing it.

- [ ] **Step 8: Commit the verified snapshot layer**

  Stage only the three task-owned files and commit:

  ```bash
  git add plugins/blender/scripts/lib/snapshot.ts plugins/blender/scripts/snapshot.ts plugins/blender/tests/snapshot.test.ts
  git commit -m "feat(blender): add read-only scene snapshot"
  ```

  Expected output: the commit succeeds and reports only the staged snapshot
  files. Task 006 can run the narrow command, read
  `SnapshotCommandResultV1`, and present the fingerprint without making its
  own MCP calls.
