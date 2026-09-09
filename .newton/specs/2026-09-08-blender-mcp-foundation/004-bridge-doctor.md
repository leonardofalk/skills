---
task: 4
slug: bridge-doctor
requires: [3]
status: pending
files:
  - plugins/blender/scripts/doctor.ts
  - plugins/blender/tests/doctor.test.ts
---

# Task Four — Bridge doctor

Read `000-overview.md` and `003-stdio-session.md` first.

Create the deterministic, read-only command that proves a configured official
Blender MCP bridge works end-to-end. The command must launch the bridge only
through task 003's session API; it must neither install, configure, nor modify
Blender or the bridge. It is an evidence command: a TCP listener alone is not
a successful diagnosis.

## Interfaces

This task consumes these exact task-003 exports. Do not reimplement JSON-RPC,
process spawning, tool-result parsing, required-tool checking, or cleanup:

```ts
import { loadBridgeProfile, BridgeProfileError, type BridgeProfileV1 } from './lib/profile.ts';
import {
  McpSessionError,
  openMcpSession,
  type McpSessionV1,
} from './lib/session.ts';
import {
  DOCTOR_REQUIRED_TOOLS,
  ToolContractError,
  readToolPayload,
  requireTools,
} from './lib/tool-contracts.ts';
```

`plugins/blender/scripts/doctor.ts` must export the following testable
boundary as well as run as the `blender-doctor` CLI:

```ts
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
  | {
      schemaVersion: 1;
      status: 'error';
      code: DoctorErrorCode;
    };

export interface DoctorDependenciesV1 {
  loadProfile?: (path: string) => BridgeProfileV1;
  openSession?: (
    profile: BridgeProfileV1,
  ) => Promise<McpSessionV1>;
}

export function runDoctor(
  profilePath: string | undefined,
  dependencies?: DoctorDependenciesV1,
): Promise<DoctorReportV1>;
```

The production defaults are exactly `loadBridgeProfile` and `openMcpSession`.
The dependencies exist only to make the orchestration testable with a fake
session; callers must not inject a command, shell input, a tool name, or an
alternate process launcher.

`runDoctor` loads the explicit profile, opens one session, then, in this exact
order, calls `initialize()` once, `listTools()` once, checks
`DOCTOR_REQUIRED_TOOLS` with `requireTools`, and calls
`callTool('get_objects_summary')` once without arguments. It must call
`readToolPayload` on the tool result and require a non-array object payload as
the minimal proof that a live scene summary was returned. The summary payload
is discarded: it must never appear in the report. On success, return the
`ok` report above, copying only the validated initializer's server name and
optional version. No other session methods or MCP tools are allowed.

Failures return a stable error report instead of throwing after the input
boundary. Map a missing/malformed `--profile` argument or any `BridgeProfileError`
to `profile_invalid`; map `McpSessionError('bridge_start_failed')` to
`bridge_start_failed`; map any timeout at any stage to `timeout`; map all other
session failures during initialization to `initialize_failed`; map session or
tool-contract failures while listing/checking tools to
`required_tool_missing`; and map session failures, `ToolContractError`, or an
invalid scene payload while calling/validating `get_objects_summary` to
`scene_read_failed`. Never include a profile path or value, child stderr,
remote error, raw MCP frame, tool payload, or caught-error message in a report
or an error written by this command.

Once a session has opened, `runDoctor` must call `close()` exactly once in a
`finally` path, regardless of the result. A cleanup failure must not replace a
completed report or produce additional stdout. If opening the session rejects,
there is no session to close.

The executable accepts exactly `--profile <path>`. On every expected command
result it writes exactly one line containing exactly one JSON-serialized
`DoctorReportV1` to stdout and no other stdout text. An `ok` report exits 0;
an error report exits 1. Invalid argument shape is an expected
`profile_invalid` report. The executable must not print a stack trace or use
`console.log` for its report. Child stderr forwarding remains task 003's
responsibility and must never be copied to this command's stdout/report.

## Steps

- [ ] **Step 1: Write failing doctor tests**

  Create `plugins/blender/tests/doctor.test.ts`. Import the public doctor
  boundary and use injected deterministic profile/session dependencies for
  unit tests. The fake `McpSessionV1` must record method calls and return
  literal, valid tool definitions/results; it must not invoke Blender, a
  socket, or a shell.

  Cover a successful run: assert the only calls are `initialize`, `listTools`,
  and `callTool('get_objects_summary', undefined)` in that order; assert each
  happens once; assert the returned report is exactly the versioned success
  shape with server identity and `sceneRead: true`; and assert `close()` runs
  once. Give the scene result both `structuredContent` and JSON text variants
  so the test proves the doctor validates but does not expose either payload.

  Cover stable failures with caught errors/messages containing an unmistakable
  fake secret. Assert the report contains neither that secret nor a profile
  path. Test a `BridgeProfileError` and missing profile path; a session start failure,
  initialization failure, and timeout; a malformed tool list, missing
  `get_objects_summary`, or list-stage session failure; and an error result,
  malformed payload, or call-stage session failure for the scene tool. Assert
  each maps to its exact code from **Interfaces**, stops before later calls,
  and closes exactly once whenever opening succeeded.

  Add a command-level test using a temporary JSON profile and a deterministic
  temporary stdio fake bridge launched with `process.execPath`. The fake must
  reply to the three expected JSON-RPC requests and record the transcript.
  Execute `doctor.ts --profile <temporary-profile>` with Node's TypeScript
  stripping enabled. Assert exit 0, stdout has exactly one newline-terminated
  JSON value, and its parsed report is the documented success shape. Execute
  it once with an invalid argument/profile containing a fake secret and assert
  exit 1, exactly one `profile_invalid` JSON report, and no secret or profile
  path in stdout or stderr. Remove all temporary test artifacts in a `finally`
  path.

- [ ] **Step 2: Run the doctor tests and confirm the expected failure**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/doctor.test.ts
  ```

  Expected output: exit code `1` with `ERR_MODULE_NOT_FOUND` for
  `plugins/blender/scripts/doctor.ts`. The failure occurs before any bridge
  process is launched.

- [ ] **Step 3: Implement the report-only doctor CLI**

  Create `plugins/blender/scripts/doctor.ts` with the exact public contracts
  in **Interfaces**. Parse the fixed CLI form deterministically, delegate
  profile parsing and all bridge communication to tasks 002–003, and implement
  the stage-aware error mapping above. Use no shell, arbitrary code execution,
  Blender write operation, render operation, filesystem output, retry loop, or
  LLM-generated calculation. Ensure only the single report writer owns stdout.

- [ ] **Step 4: Run the focused doctor tests**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/doctor.test.ts
  ```

  Expected output: exit code `0`. Every unit and fake-bridge command test
  passes without a running Blender instance.

- [ ] **Step 5: Run repository verification**

  Run from the repository root:

  ```bash
  npm test
  npm run validate
  ```

  Expected output: both commands exit `0`. `npm test` retains at least 95%
  line and function coverage for every discovered
  `plugins/*/scripts/lib/**` module, and `npm run validate` ends with
  `All manifests valid.`

- [ ] **Step 6: Inspect the staged scope**

  Run from the repository root:

  ```bash
  git status --short
  ```

  Expected output: this task changes only the two paths in its frontmatter.
  Stop and report any overlapping existing user change instead of replacing
  it.

- [ ] **Step 7: Commit the verified doctor**

  Stage only the two files owned by this task and create one commit:

  ```bash
  git add plugins/blender/scripts/doctor.ts plugins/blender/tests/doctor.test.ts
  git commit -m "feat(blender): add bridge doctor cli"
  ```

  Expected output: the commit succeeds and reports only the staged doctor
  files. Task 006 can invoke the CLI, consume its versioned report, and turn
  its six stable failure codes into concise beginner-facing guidance.
