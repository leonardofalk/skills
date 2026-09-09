---
task: 3
slug: stdio-session
requires: [2]
status: pending
files:
  - plugins/blender/scripts/lib/session.ts
  - plugins/blender/scripts/lib/tool-contracts.ts
  - plugins/blender/tests/session.test.ts
  - plugins/blender/tests/tool-contracts.test.ts
---

# Task Three — Stdio session and tool contracts

Read `000-overview.md` first.

## Interfaces

Task 002 supplies the following exact inputs. This task must import these
names from their declared files; it must not duplicate JSON-RPC framing or
profile validation:

```ts
import type { BridgeProfileV1 } from './profile.ts';
import {
  JsonRpcFrameError,
  decodeResponseLine,
  encodeNotification,
  encodeRequest,
  type JsonRpcId,
  type JsonRpcResponseV2,
} from './jsonrpc.ts';
```

`session.ts` produces the session API consumed by tasks 004 and 005:

```ts
import type { Writable, Readable } from 'node:stream';
import type { BridgeProfileV1 } from './profile.ts';
import type { McpToolCallResultV1, McpToolDefinitionV1 } from './tool-contracts.ts';

export type McpSessionErrorCode =
  | 'bridge_start_failed'
  | 'initialize_failed'
  | 'timeout'
  | 'protocol_error'
  | 'remote_error'
  | 'stdio_write_failed'
  | 'session_closed';

export class McpSessionError extends Error {
  readonly code: McpSessionErrorCode;
}

export interface McpInitializeResultV1 {
  protocolVersion: string;
  serverInfo: { name: string; version?: string };
  capabilities: Record<string, unknown>;
  instructions?: string;
}

export interface McpStdioChildV1 {
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  exitCode: number | null;
  killed: boolean;
  kill(signal?: NodeJS.Signals | number): boolean;
  once(event: 'error' | 'exit' | 'close', listener: (...args: unknown[]) => void): unknown;
  removeListener(
    event: 'error' | 'exit' | 'close',
    listener: (...args: unknown[]) => void,
  ): unknown;
}

export interface McpSpawnOptionsV1 {
  cwd?: string;
  env: NodeJS.ProcessEnv;
  shell: false;
  stdio: ['pipe', 'pipe', 'pipe'];
}

export type McpSpawnV1 = (
  command: string,
  args: readonly string[],
  options: McpSpawnOptionsV1,
) => McpStdioChildV1;

export interface OpenMcpSessionOptionsV1 {
  spawn?: McpSpawnV1;
  environment?: NodeJS.ProcessEnv;
}

export interface McpSessionV1 {
  initialize(): Promise<McpInitializeResultV1>;
  listTools(): Promise<readonly McpToolDefinitionV1[]>;
  callTool(name: string, args?: Record<string, unknown>): Promise<McpToolCallResultV1>;
  close(): Promise<void>;
}

export function openMcpSession(
  profile: BridgeProfileV1,
  options?: OpenMcpSessionOptionsV1,
): Promise<McpSessionV1>;
```

`openMcpSession` is the sole process-launch API. Before it creates a child,
it resolves the validated profile into one of the safe, fixed launch forms
below. The process always receives `shell: false`, exactly three pipes, the
optional profile working directory, and a fresh environment made from the
injected/process environment with only `profile.env` overlaid. It never
constructs a shell command string. Child stderr is streamed unchanged to the
parent stderr and never retained in a result or exception.

### Resolved launch rule

This task owns a private resolved-launch boundary; it does not alter
`BridgeProfileV1` or the public `openMcpSession` signature. Resolve the
profile before calling the injected/default `McpSpawnV1`, registering child
listeners, or starting a timeout. A rejected form returns the existing
generic `McpSessionError('bridge_start_failed')`, with no profile-derived
text, and makes no spawn call.

Normalize only for classification: replace `\\` with `/`, take the final
path component, and compare its basename and extension in lower case. Keep
the original `profile.command` untouched for the argument-array launch.

1. Reject a command whose basename is any shell executable, before spawn:
   `sh`, `sh.exe`, `bash`, `bash.exe`, `zsh`, `zsh.exe`, `fish`, `fish.exe`,
   `cmd`, `cmd.exe`, `powershell`, `powershell.exe`, `pwsh`, or `pwsh.exe`.
2. A direct executable is the normal form. It must be extensionless or end in
   `.exe`; launch it as `profile.command` and `profile.args` using
   `shell: false`. This conservative extension rule makes the decision
   deterministic without probing the target filesystem; every other script
   extension is rejected rather than handed to an implicit interpreter.
3. The sole script exception is a `.cmd` bridge launcher. Accept it only when
   `profile.args` is empty and the complete script path has no ASCII or
   Unicode whitespace, quote (`'` or `"`), or shell metacharacter
   (`|`, `&`, `;`, backtick, `$`, `<`, `>`, `(`, `)`, `!`, `^`). Launch it with
   the fixed executable `cmd.exe` and the fixed separate arguments
   `['/d', '/s', '/c', profile.command]`, still with `shell: false`. The
   script path is the final argument value; it is never concatenated into a
   command string.
4. Reject every other extension or invalid launcher form before child
   creation. Do not add an interpreter fallback, inspect executable bits, or
   derive a command line from any profile value.

The first `initialize()` sends id `1`, method `initialize`, and this exact
payload:

```ts
{
  protocolVersion: '2025-03-26',
  capabilities: {},
  clientInfo: { name: 'blender-plugin', version: '0.1.0' },
}
```

After its successful matching response, it sends exactly one
`notifications/initialized` notification. A second `initialize()` returns the
cached validated result and writes nothing. Calls made before successful
initialization reject with `initialize_failed`. The startup timeout applies to
process startup and initialization; all subsequent response waits use
`toolTimeoutMs`. Requests get consecutive numeric ids, starting at `1`, and
are serialized in call order. A response is matched only to the active
request; a mismatching id, a malformed/outsize line, malformed initialization
result, child exit, or stream failure rejects the active and queued operations
with one documented `McpSessionError`, then closes the session.

Initialization accepts only a JSON-RPC success result that is a plain object
with the allowed top-level keys `protocolVersion`, `serverInfo`,
`capabilities`, and optional `instructions`; any other top-level member is
invalid. `protocolVersion` and `serverInfo.name` are non-empty strings after
trimming and contain no CR or LF. `serverInfo` is a plain object with only
`name` and optional `version`; when present, `version` follows the same
non-empty, no-CR/LF string rule. `capabilities` is a non-null, non-array plain
object. Its members are deliberately unconstrained and preserved because MCP
capabilities are extensible. If present, `instructions` is a string without CR
or LF. The session returns frozen copies containing only these validated
members. A remote JSON-RPC error response to `initialize`, or a valid
JSON-RPC success response whose result violates any of these rules, rejects
every waiting `initialize()` promise as `initialize_failed`, writes no
`notifications/initialized`, clears the startup timer, and closes the child.
Malformed JSON-RPC framing remains `protocol_error`; a startup timeout remains
`timeout`. After an initialization failure has closed the session, a new public
operation rejects as `session_closed`.

`listTools()` calls `tools/list` and passes its success result to
`parseToolListResult`. `callTool()` calls `tools/call` with exactly
`{ name, arguments: args ?? {} }`, rejects a JSON-RPC remote error as
`remote_error`, and passes a success result to `parseToolCallResult`.
`close()` is idempotent: it stops accepting requests, rejects any waiting work
as `session_closed`, ends stdin, sends `SIGTERM` only if the child has not
already exited, detaches the listeners owned by the session, and resolves
without waiting indefinitely for an uncooperative process.

The session never assumes exclusive ownership of the child. It retains every
callback it registers on the child and calls the typed `removeListener` only
for those callback identities during cleanup; it must never call
`removeAllListeners` on a child, stdin, stdout, or stderr.

`tool-contracts.ts` produces the deterministic validation used by tasks 003–005:

```ts
export const DOCTOR_REQUIRED_TOOLS: readonly ['get_objects_summary'];
export const SNAPSHOT_REQUIRED_TOOLS: readonly [
  'get_objects_summary',
  'get_object_detail_summary',
];

export interface McpToolDefinitionV1 {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpToolTextContentV1 {
  type: 'text';
  text: string;
}

export interface McpToolCallResultV1 {
  content: readonly McpToolTextContentV1[];
  structuredContent?: unknown;
}

export type ToolContractErrorCode =
  | 'tool_list_invalid'
  | 'required_tool_missing'
  | 'tool_result_invalid'
  | 'tool_result_error'
  | 'tool_payload_invalid';

export class ToolContractError extends Error {
  readonly code: ToolContractErrorCode;
}

export function parseToolListResult(result: unknown): readonly McpToolDefinitionV1[];
export function requireTools(
  tools: readonly McpToolDefinitionV1[],
  required: readonly string[],
): void;
export function parseToolCallResult(result: unknown): McpToolCallResultV1;
export function readToolPayload(result: McpToolCallResultV1): unknown;
```

`parseToolListResult` accepts only `{ tools: [...] }`, validates each tool
definition's non-empty unique name and optional text description/object input
schema, and returns immutable copies. `requireTools` rejects the first missing
name in caller order. `parseToolCallResult` accepts an object with a nonempty
array of text content blocks, optional `structuredContent`, and optional
`isError`. `isError: true` is `tool_result_error`; unsupported content blocks,
empty text, invalid fields, and unknown top-level members are
`tool_result_invalid`. `readToolPayload` returns `structuredContent` when
present; otherwise it decodes exactly one text block as JSON. Multiple text
blocks or invalid JSON are `tool_payload_invalid`. None of these errors may
embed a child stderr line, a profile value, or a raw payload.

## Steps

- [ ] **Step 1: Write failing tool-contract tests**

  Create `plugins/blender/tests/tool-contracts.test.ts`. Test all exported
  constants and functions using literal MCP responses. It must prove that a
  valid `tools/list` response returns independent immutable definitions;
  duplicate/empty names, array/non-object roots, malformed descriptions or
  schemas, and unknown fields each raise `ToolContractError` with
  `tool_list_invalid`; and `requireTools` reports `required_tool_missing` for
  the first missing member of `SNAPSHOT_REQUIRED_TOOLS`.

  Test `parseToolCallResult` with a single JSON text block and with an object
  `structuredContent`, then verify `readToolPayload` returns the latter
  unchanged or parses the former. Cover `isError: true`, empty/non-text
  content, invalid top-level shape, an empty content array, multiple text
  blocks, and invalid JSON. Assert the stable error codes above and assert
  error messages do not contain the malformed payload text.

- [ ] **Step 2: Run the tool-contract tests and confirm the expected failure**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/tool-contracts.test.ts
  ```

  Expected output: exit code `1` with `ERR_MODULE_NOT_FOUND` for
  `scripts/lib/tool-contracts.ts`. Do not alter the test to accept a missing
  module.

- [ ] **Step 3: Implement the tool-contract boundary**

  Create `plugins/blender/scripts/lib/tool-contracts.ts` with exactly the
  exports and validation behavior in **Interfaces**. Use local structural
  guards, never coercion. Freeze the two required-tool arrays, every returned
  tool definition, and returned tool/content arrays so callers cannot change a
  validated contract after the fact. Keep remote error messages generic and
  stable; only `requireTools` may name the required tool that is absent.

- [ ] **Step 4: Run the tool-contract tests and confirm they pass**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/tool-contracts.test.ts
  ```

  Expected output: exit code `0`, every tool-contract subtest passes, and no
  profile, process, or Blender dependency is required.

- [ ] **Step 5: Write failing session tests with a deterministic fake bridge**

  Create `plugins/blender/tests/session.test.ts`. Build the fake bridge in the
  test file from `PassThrough` stdin/stdout/stderr streams and an injected
  `McpSpawnV1`; do not invoke a shell or require Blender. Record each line
  written to fake stdin and make the fake server emit a chosen stdout line,
  child error, exit, or no reply.

  Use a valid direct-executable `BridgeProfileV1`, such as
  `C:\\bridge\\blender-mcp.exe` with `['--stdio']`, with a 1,000 ms startup
  timeout and tool timeout. Assert the following complete protocol transcript
  on the happy path: the first line is `initialize` with id `1` and the exact
  initialization payload above; the second is `notifications/initialized`;
  then `tools/list` id `2`; then a `tools/call` id `3` whose parameters are
  `{ name: 'get_objects_summary', arguments: {} }`. Emit matching valid
  responses and assert `initialize`, `listTools`, and `callTool` return their
  documented values. Include optional valid `instructions` in the initialization
  response and assert the returned root, `serverInfo`, and `capabilities` are
  independent frozen copies containing only the allowed fields. Also assert the
  direct-executable spawn call uses the profile command and args unchanged,
  `shell: false`, exactly three `pipe` stdio entries, the
  profile cwd, inherited environment plus profile environment, and no shell
  string.

  Add separate tests for all of the following:

  - a valid `.cmd` launcher with empty profile arguments creates exactly one
    child using command `cmd.exe` and arguments
    `['/d', '/s', '/c', profile.command]`; it keeps `shell: false`, preserves
    the ordinary cwd/environment behavior, and can initialize successfully;
  - a `.cmd` launcher with any profile argument, or with a complete path
    containing whitespace, a single or double quote, or any of `|`, `&`, `;`,
    backtick, `$`, `<`, `>`, `(`, `)`, `!`, or `^`, rejects as the generic
    `bridge_start_failed` before creating a child. Exercise each category with
    literal profiles and assert the spawn spy has no call;
  - each direct profile command with basename `bash.exe`, `sh.exe`, or
    `pwsh.exe` rejects as `bridge_start_failed` before child creation, with no
    spawn call and no profile-derived text in the error. The implementation
    must enforce the complete shell-basename denylist in **Resolved launch
    rule**, not just these three representatives;
  - a non-`.cmd`, non-direct extension such as `bridge.ps1` rejects as
    `bridge_start_failed` before child creation and makes no spawn call;

  - two concurrent `initialize()` calls write one initialize request and one
  notification; a later call uses the cached result;
  - concurrent tool requests write and resolve strictly in invocation order,
    with consecutive ids and no second request before the first response;
  - `listTools` and `callTool` before initialization reject with
    `initialize_failed` and write no request;
  - a malformed stdout line, a response for another id, and a line larger than
    `MAX_JSONRPC_LINE_BYTES` each reject with `protocol_error`, terminate the
    session, and do not expose the raw line;
  - a JSON-RPC `error` response to `tools/call` is `remote_error` without its
    remote message; a JSON-RPC `error` response to `initialize` is
    `initialize_failed`, sends no initialized notification, and closes the
    fake;
  - each malformed initialization result — omitted, empty, or CR/LF-bearing
    `protocolVersion`; missing, empty, CR/LF-bearing, or unknown-member
    `serverInfo`; an invalid optional `serverInfo.version`; null/array
    `capabilities`; invalid `instructions`; or an unknown top-level result
    member — is `initialize_failed`, writes no notification, clears its timer,
    and leaves no cached initialization result. A malformed JSON-RPC frame for
    `initialize` is instead `protocol_error`;
  - a startup/init timeout and a tool timeout reject as `timeout`, kill the
    fake once, and leave no pending timer that keeps the test runner alive;
  - a child `error`, stdout stream error, and premature child exit reject as
    `bridge_start_failed` before initialization and `session_closed` after it;
  - a synchronous spawn throw becomes `bridge_start_failed` without command,
    args, environment, or thrown message in the session error;
  - `close()` ends stdin, sends `SIGTERM` only to a live child, rejects queued
    work as `session_closed`, can run twice, and settles promptly after an
    exit, error, or already-exited child. Attach an independent fake-child
    exit listener before opening the session, then prove close removes only the
    listener identities registered by the session and leaves the independent
    listener able to observe the later exit.

  Each asynchronous test must use bounded timers and await every promise; it
  must not use real-time sleeps longer than the 1,000 ms validated minimum.

- [ ] **Step 6: Run the session tests and confirm the expected failure**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/session.test.ts
  ```

  Expected output: exit code `1` with `ERR_MODULE_NOT_FOUND` for
  `scripts/lib/session.ts`. The initial failure must occur before a fake
  process is started.

- [ ] **Step 7: Implement the ordered stdio session**

  Create `plugins/blender/scripts/lib/session.ts` with exactly the public API
  in **Interfaces**. Use `node:child_process`'s `spawn` as the default injected
  launcher and adapt it only at the type boundary to `McpSpawnV1`. First
  implement the private resolved-launch rule in **Interfaces**. A direct
  executable uses the original `profile.command` and a copied
  `profile.args`; the validated `.cmd` exception uses only the literals
  `cmd.exe`, `/d`, `/s`, and `/c`, followed by the original validated script
  path as one final argument. Pass the resolved values as separate spawn
  arguments with `shell: false`. Never use `exec`, `execFile`, `spawnSync`, a
  shell, filesystem probing, an interpreter fallback, or a command string
  constructed from profile fields. Every rejected resolved-launch form must
  return the generic `bridge_start_failed` error before a child, listener, or
  timer exists.

  Buffer stdout only until `\n`, process complete lines serially, strip one
  trailing `\r`, and reject an incomplete buffer once its UTF-8 byte length
  exceeds `MAX_JSONRPC_LINE_BYTES`. Route complete lines through the exact
  task-002 `decodeResponseLine`; translate any `JsonRpcFrameError` into one
  generic `McpSessionError('protocol_error')`. No server notification is
  expected in this one-request-at-a-time v1 client, so any stdout line that
  cannot be decoded as the active request's response is a protocol failure and
  may not satisfy or reorder a pending request.

  Queue every request behind the preceding request. Set one timeout only when
  that request is written, clear it on every terminal path, and use
  `startupTimeoutMs` through successful initialization and `toolTimeoutMs`
  afterward. Before emitting `notifications/initialized`, validate and freeze
  the initialization result exactly as specified in **Interfaces**; map remote
  initialization errors and invalid initialization result data to
  `initialize_failed`, while preserving the distinct `protocol_error` and
  `timeout` cases. Wrap all child/stdin/stdout lifecycle failures in the exact
  session codes defined above. Preserve no raw server, profile, command, or
  stderr data in `McpSessionError` messages. `close()` must be safe during any
  lifecycle state and must not leave a promise or its own listener that retains
  the child. Store each registered child-listener reference and detach it with
  `removeListener`; do not use `removeAllListeners` or remove a listener that
  the session did not register.

- [ ] **Step 8: Run the focused session and contract tests**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/session.test.ts plugins/blender/tests/tool-contracts.test.ts
  ```

  Expected output: exit code `0`, all fake-bridge protocol, timeout, ordering,
  cleanup, and contract-validation subtests pass. The command must start no
  real Blender process.

- [ ] **Step 9: Run the repository test suite and validation**

  Run from the repository root:

  ```bash
  npm test
  npm run validate
  ```

  Expected output: both commands exit `0`. `npm test` reports at least 95%
  line and function coverage for every discovered `plugins/*/scripts/lib/**`
  module, including the two libraries added here. `npm run validate` ends with
  `All manifests valid.`

- [ ] **Step 10: Inspect the staged scope**

  Run from the repository root:

  ```bash
  git status --short
  ```

  Expected output: this task changes only the four paths in its frontmatter.
  Stop and report any overlapping existing user change instead of replacing it.

- [ ] **Step 11: Commit the verified session layer**

  Stage only the four files owned by this task and create one commit:

  ```bash
  git add plugins/blender/scripts/lib/session.ts plugins/blender/scripts/lib/tool-contracts.ts plugins/blender/tests/session.test.ts plugins/blender/tests/tool-contracts.test.ts
  git commit -m "feat(blender): add ordered MCP stdio session"
  ```

  Expected output: the commit succeeds and reports only the staged session and
  tool-contract files. Tasks 004 and 005 can then use `openMcpSession`, the
  documented session error codes, required-tool constants, and payload helpers
  without implementing another MCP client.
