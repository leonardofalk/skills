---
task: 3
slug: gh-preflight
requires: [2]
status: done
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/gh.ts
  - plugins/lgtm/scripts/preflight.ts
  - plugins/lgtm/tests/preflight.test.ts
---

# Task Third — gh CLI Preflight Gate

Read `000-overview.md` first: the Architecture section's sequence
diagram (`S->>P: preflight.ts` runs before `fetch-pr.ts`), the `003 |
gh-preflight` row of the task table, and "Entry-state notes for
executors" — its first bullet ("`gh` is version 2.97.0, authenticated
with scopes `admin:public_key, gist, read:org, repo`") is the real,
already-verified state this task's fixtures are modeled on.

This is the first `lgtm` code besides Task 2's scaffold: an injectable
wrapper around the `gh` binary plus pure output parsers
(`scripts/lib/gh.ts`), and a CLI that runs the gate and fails loudly
(`scripts/preflight.ts`).

## Interfaces

**Consumes from Task 2:** `plugins/lgtm/` already exists, and root
`package.json`'s `test` script glob and `--test-coverage-include`
already cover `plugins/lgtm/tests/*.test.ts` and
`plugins/lgtm/scripts/lib/**`. This task never touches `package.json`;
every command below runs `node --test` directly against this one file,
so it verifies independently of Task 2's exact glob syntax — `npm run
test` in Step 8 is only the final cross-check.

**Produces for dependents** (Task 5 `fetch-pr`, Task 6 `resolve-spec`,
Task 10 `resolve-threads`, all `requires: [3, ...]`):

```ts
// plugins/lgtm/scripts/lib/gh.ts
export interface GhResult { code: number; stdout: string; stderr: string }
export interface GhRunner { run(args: string[]): GhResult }
export const GH_NOT_FOUND = 127;
export class SpawnGhRunner implements GhRunner {
  constructor(bin?: string); // defaults to "gh"
  run(args: string[]): GhResult;
}
```

Tasks 5/6/10 reuse this triad as their own injectable `gh pr view` /
`gh pr diff` / `gh api graphql` boundary. None of the three may reuse
`parseGhVersion`, `parseGhAuthStatus`, `compareVersions`, `GhVersion`,
or `GhAuthStatus` — preflight-only parsing helpers. `preflight.ts`
itself is a standalone gate the orchestrating skill runs once, up
front, per the sequence diagram — never imported by Tasks 5/6/10.

## Design notes (verified against this repo and a real `gh` install)

- `SpawnGhRunner.run()` treats any truthy `proc.error` as "not
  spawnable" and maps it to `GH_NOT_FOUND` (127) without branching on
  `.code` — verified empirically that a nonexistent binary surfaces
  `EACCES` on this sandbox (Linux/WSL2), not the more commonly assumed
  `ENOENT`; checking only `ENOENT` would have missed it.
- `SpawnGhRunner`'s binary name is a constructor parameter (default
  `"gh"`) only so its own tests can spawn a real, always-present
  process (`process.execPath`, or a nonexistent name) without ever
  invoking the real `gh` binary.
- `parseGhAuthStatus` slices `stdout` into one block per `Logged in to
  <host> account <account>` match (using that match's `.index` and the
  next match's `.index`, or `stdout.length` for the last block) before
  searching each block for its own `Token scopes:` line — this is what
  stops one host's scopes leaking into another's, confirmed with a
  two-host fixture.
- Verified empirically that non-interactive `gh auth status` writes its
  full report, including `Token scopes:`, to **stdout** with exit `0`,
  and the "not logged in" sentence to **stderr** with exit `1`; so
  `parseGhAuthStatus` only ever runs on `authResult.stdout`, after
  `authResult.code === 0`.
- `runPreflightChecks` checks version before auth so a missing/ancient
  `gh` never surfaces a misleading auth error first.
- `main(runner: GhRunner = new SpawnGhRunner())` takes the runner as an
  optional parameter so tests call `main(fakeRunner)` directly, instead
  of spawning `preflight.ts` as a child process the way the Newton
  plugin's `plugins/newton/tests/init.test.ts` spawns `init.ts` —
  doing that here would exercise
  `main()`'s default `new SpawnGhRunner()` against the machine's real
  `gh`, violating "test the fake runner, never the real binary."

- [ ] **Step 1: Write `plugins/lgtm/tests/preflight.test.ts` (failing test)**

  Create the file:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import {
    SpawnGhRunner,
    parseGhVersion,
    parseGhAuthStatus,
    compareVersions,
    GH_NOT_FOUND,
    type GhRunner,
    type GhResult,
  } from '../scripts/lib/gh.ts';
  import { runPreflightChecks, main } from '../scripts/preflight.ts';

  class FakeGhRunner implements GhRunner {
    private readonly responses: Record<string, GhResult>;
    constructor(responses: Record<string, GhResult>) {
      this.responses = responses;
    }
    run(args: string[]): GhResult {
      const key = args.join(' ');
      const response = this.responses[key];
      if (response === undefined) throw new Error(`FakeGhRunner: no canned response for "gh ${key}"`);
      return response;
    }
  }

  function capture(stream: 'stdout' | 'stderr', fn: () => number): { code: number; text: string } {
    let text = '';
    const orig = process[stream].write.bind(process[stream]);
    process[stream].write = ((chunk: string) => { text += chunk; return true; }) as typeof orig;
    try { return { code: fn(), text }; } finally { process[stream].write = orig; }
  }

  // --- lib/gh.ts: parseGhVersion ---

  test('parseGhVersion extracts major/minor/patch from real gh --version output', () => {
    assert.deepEqual(
      parseGhVersion('gh version 2.63.0 (2025-01-01)\nhttps://github.com/cli/cli/releases/tag/v2.63.0\n'),
      { major: 2, minor: 63, patch: 0 },
    );
  });

  test('parseGhVersion returns null for output that does not start with "gh version"', () => {
    assert.equal(parseGhVersion('command not found: gh\n'), null);
  });

  // --- lib/gh.ts: compareVersions ---

  test('compareVersions orders by major, then minor, then patch', () => {
    assert.ok(compareVersions({ major: 3, minor: 0, patch: 0 }, { major: 2, minor: 99, patch: 9 }) > 0);
    assert.equal(compareVersions({ major: 2, minor: 55, patch: 0 }, { major: 2, minor: 55, patch: 0 }), 0);
  });

  // --- lib/gh.ts: parseGhAuthStatus ---

  const SINGLE_HOST_STATUS = `github.com
    ✓ Logged in to github.com account leonardofalk (/home/leonardo/.config/gh/hosts.yml)
    - Token scopes: 'admin:public_key', 'gist', 'read:org', 'repo'
  `;

  test('parseGhAuthStatus extracts host, account and scopes from a single-host block', () => {
    assert.deepEqual(parseGhAuthStatus(SINGLE_HOST_STATUS), [
      { host: 'github.com', account: 'leonardofalk', scopes: ['admin:public_key', 'gist', 'read:org', 'repo'] },
    ]);
  });

  const MULTI_HOST_STATUS = `github.com
    ✓ Logged in to github.com account leonardofalk (keyring)
    - Token scopes: 'gist', 'read:org'

  ghe.example.com
    ✓ Logged in to ghe.example.com account other-user (keyring)
    - Token scopes: 'repo'
  `;

  test('parseGhAuthStatus splits multiple host blocks and does not leak scopes between them', () => {
    assert.deepEqual(parseGhAuthStatus(MULTI_HOST_STATUS), [
      { host: 'github.com', account: 'leonardofalk', scopes: ['gist', 'read:org'] },
      { host: 'ghe.example.com', account: 'other-user', scopes: ['repo'] },
    ]);
  });

  // --- lib/gh.ts: SpawnGhRunner ---

  test('SpawnGhRunner runs a real process and captures its exit code, stdout and stderr', () => {
    const runner = new SpawnGhRunner(process.execPath);
    const result = runner.run(['-e', "process.stdout.write('out'); process.stderr.write('err'); process.exitCode = 3;"]);
    assert.deepEqual(result, { code: 3, stdout: 'out', stderr: 'err' });
  });

  test('SpawnGhRunner maps a spawn failure (binary not found) to GH_NOT_FOUND with the OS error as stderr', () => {
    const runner = new SpawnGhRunner('lgtm-preflight-test-nonexistent-binary');
    const result = runner.run(['--version']);
    assert.equal(result.code, GH_NOT_FOUND);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /lgtm-preflight-test-nonexistent-binary/);
  });

  // --- preflight.ts: runPreflightChecks ---

  const OK_VERSION: GhResult = { code: 0, stdout: 'gh version 2.63.0 (2025-01-01)\n', stderr: '' };
  const OK_AUTH: GhResult = { code: 0, stdout: SINGLE_HOST_STATUS, stderr: '' };

  test('runPreflightChecks passes when gh is new enough and github.com is authenticated with the repo scope', () => {
    const runner = new FakeGhRunner({ '--version': OK_VERSION, 'auth status': OK_AUTH });
    assert.deepEqual(runPreflightChecks(runner), { ok: true });
  });

  test('runPreflightChecks fails when gh is not on PATH', () => {
    const runner = new FakeGhRunner({ '--version': { code: GH_NOT_FOUND, stdout: '', stderr: 'spawnSync gh ENOENT' } });
    const result = runPreflightChecks(runner);
    assert.equal(result.ok, false);
    assert.equal(
      result.message,
      'lgtm: gh CLI not found on PATH (exit 127). Install it from https://cli.github.com/ and retry.',
    );
  });

  test('runPreflightChecks fails when gh --version output cannot be parsed', () => {
    const runner = new FakeGhRunner({ '--version': { code: 0, stdout: 'unexpected output\n', stderr: '' } });
    const result = runPreflightChecks(runner);
    assert.equal(result.ok, false);
    assert.equal(result.message, 'lgtm: could not parse "gh --version" output: unexpected output');
  });

  test('runPreflightChecks fails when the installed gh version is below the minimum', () => {
    const runner = new FakeGhRunner({ '--version': { code: 0, stdout: 'gh version 2.40.1 (2024-01-01)\n', stderr: '' } });
    const result = runPreflightChecks(runner);
    assert.equal(result.ok, false);
    assert.equal(
      result.message,
      'lgtm: gh CLI 2.40.1 is older than the minimum required 2.55.0. Upgrade with your package manager or https://cli.github.com/.',
    );
  });

  test('runPreflightChecks fails when no GitHub host is authenticated', () => {
    const runner = new FakeGhRunner({
      '--version': OK_VERSION,
      'auth status': { code: 1, stdout: '', stderr: 'You are not logged into any GitHub hosts. To log in, run: gh auth login\n' },
    });
    const result = runPreflightChecks(runner);
    assert.equal(result.ok, false);
    assert.equal(
      result.message,
      'lgtm: no GitHub host is authenticated. Run "gh auth login" and retry. (You are not logged into any GitHub hosts. To log in, run: gh auth login)',
    );
  });

  test('runPreflightChecks fails when github.com is not among the authenticated hosts', () => {
    const runner = new FakeGhRunner({
      '--version': OK_VERSION,
      'auth status': {
        code: 0,
        stdout: "ghe.example.com\n  ✓ Logged in to ghe.example.com account other-user (keyring)\n  - Token scopes: 'repo'\n",
        stderr: '',
      },
    });
    const result = runPreflightChecks(runner);
    assert.equal(result.ok, false);
    assert.equal(
      result.message,
      'lgtm: no authenticated account found for github.com. Run "gh auth login --hostname github.com" and retry.',
    );
  });

  test('runPreflightChecks fails when the github.com token is missing the repo scope', () => {
    const runner = new FakeGhRunner({
      '--version': OK_VERSION,
      'auth status': {
        code: 0,
        stdout: "github.com\n  ✓ Logged in to github.com account leonardofalk (keyring)\n  - Token scopes: 'gist', 'read:org'\n",
        stderr: '',
      },
    });
    const result = runPreflightChecks(runner);
    assert.equal(result.ok, false);
    assert.equal(
      result.message,
      'lgtm: the github.com token for account leonardofalk is missing the "repo" scope (has: gist, read:org). Run "gh auth refresh -h github.com -s repo" and retry.',
    );
  });

  // --- preflight.ts: main() ---

  test('main() writes "lgtm: gh preflight OK" to stdout and returns 0 on success', () => {
    const runner = new FakeGhRunner({ '--version': OK_VERSION, 'auth status': OK_AUTH });
    const { code, text } = capture('stdout', () => main(runner));
    assert.equal(code, 0);
    assert.equal(text, 'lgtm: gh preflight OK\n');
  });

  test('main() writes the failure message to stderr and returns 1 on failure', () => {
    const runner = new FakeGhRunner({ '--version': { code: GH_NOT_FOUND, stdout: '', stderr: 'nope' } });
    const { code, text } = capture('stderr', () => main(runner));
    assert.equal(code, 1);
    assert.equal(text, 'lgtm: gh CLI not found on PATH (exit 127). Install it from https://cli.github.com/ and retry.\n');
  });
  ```

- [ ] **Step 2: Run tests to verify they fail**

  Run: `node --test plugins/lgtm/tests/preflight.test.ts`
  Expected: FAIL — module resolution error (path prefix will match your
  checkout; verified verbatim against this exact scaffold):
  ```
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/lgtm/scripts/lib/gh.ts' imported from '.../plugins/lgtm/tests/preflight.test.ts'
  ```

- [ ] **Step 3: Implement `plugins/lgtm/scripts/lib/gh.ts`**

  Create the file:

  ```ts
  import { spawnSync } from 'node:child_process';

  export interface GhResult {
    code: number;
    stdout: string;
    stderr: string;
  }

  export interface GhRunner {
    run(args: string[]): GhResult;
  }

  /** Exit code returned by run() when the binary itself could not be spawned (mirrors the shell's own "command not found" convention). */
  export const GH_NOT_FOUND = 127;

  /** Real GhRunner backed by spawnSync. `bin` defaults to "gh" but is injectable so tests never spawn the real gh binary. */
  export class SpawnGhRunner implements GhRunner {
    private readonly bin: string;

    constructor(bin: string = 'gh') {
      this.bin = bin;
    }

    run(args: string[]): GhResult {
      const proc = spawnSync(this.bin, args, { encoding: 'utf8' });
      if (proc.error) {
        return { code: GH_NOT_FOUND, stdout: '', stderr: proc.error.message };
      }
      return { code: proc.status ?? GH_NOT_FOUND, stdout: proc.stdout ?? '', stderr: proc.stderr ?? '' };
    }
  }

  export interface GhVersion {
    major: number;
    minor: number;
    patch: number;
  }

  const VERSION_RE = /^gh version (\d+)\.(\d+)\.(\d+)/;

  /** Parses the first line of `gh --version` output (e.g. "gh version 2.63.0 (2025-01-01)"). Returns null when the text does not match. */
  export function parseGhVersion(stdout: string): GhVersion | null {
    const match = VERSION_RE.exec(stdout);
    if (match === null) return null;
    return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
  }

  /** Negative when a < b, positive when a > b, zero when equal. Compares major, then minor, then patch. */
  export function compareVersions(a: GhVersion, b: GhVersion): number {
    if (a.major !== b.major) return a.major - b.major;
    if (a.minor !== b.minor) return a.minor - b.minor;
    return a.patch - b.patch;
  }

  export interface GhAuthStatus {
    host: string;
    account: string;
    scopes: string[];
  }

  const HOST_ACCOUNT_RE = /Logged in to (\S+) account (\S+)/g;
  const SCOPES_RE = /Token scopes:\s*(.*)/;

  /** Parses `gh auth status` stdout into one entry per authenticated host block; returns [] when no host is logged in. */
  export function parseGhAuthStatus(stdout: string): GhAuthStatus[] {
    const matches = [...stdout.matchAll(HOST_ACCOUNT_RE)];
    return matches.map((match, i) => {
      const start = match.index ?? 0;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? stdout.length) : stdout.length;
      const block = stdout.slice(start, end);
      const scopesMatch = SCOPES_RE.exec(block);
      const scopes = scopesMatch === null
        ? []
        : scopesMatch[1]
            .split(',')
            .map((s) => s.trim().replace(/^'|'$/g, ''))
            .filter((s) => s.length > 0);
      return { host: match[1], account: match[2], scopes };
    });
  }
  ```

- [ ] **Step 4: Run tests to verify the next failure**

  Run: `node --test plugins/lgtm/tests/preflight.test.ts`
  Expected: FAIL — `lib/gh.ts` now resolves, so the same error now names
  the still-missing `preflight.ts` (verified verbatim):
  ```
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/lgtm/scripts/preflight.ts' imported from '.../plugins/lgtm/tests/preflight.test.ts'
  ```

- [ ] **Step 5: Implement `plugins/lgtm/scripts/preflight.ts`**

  Create the file:

  ```ts
  import {
    SpawnGhRunner,
    parseGhVersion,
    parseGhAuthStatus,
    compareVersions,
    type GhRunner,
    type GhVersion,
  } from './lib/gh.ts';

  export const MIN_GH_VERSION: GhVersion = { major: 2, minor: 55, patch: 0 };
  const REQUIRED_HOST = 'github.com';
  const REQUIRED_SCOPE = 'repo';

  export interface PreflightResult {
    ok: boolean;
    message?: string;
  }

  function versionLabel(v: GhVersion): string {
    return `${v.major}.${v.minor}.${v.patch}`;
  }

  /** Runs the gh CLI gate: binary present, version >= minVersion, a github.com host authenticated, and its token carries the repo scope. */
  export function runPreflightChecks(runner: GhRunner, minVersion: GhVersion = MIN_GH_VERSION): PreflightResult {
    const versionResult = runner.run(['--version']);
    if (versionResult.code !== 0) {
      return {
        ok: false,
        message: `lgtm: gh CLI not found on PATH (exit ${versionResult.code}). Install it from https://cli.github.com/ and retry.`,
      };
    }
    const version = parseGhVersion(versionResult.stdout);
    if (version === null) {
      return {
        ok: false,
        message: `lgtm: could not parse "gh --version" output: ${versionResult.stdout.trim() || '(empty)'}`,
      };
    }
    if (compareVersions(version, minVersion) < 0) {
      return {
        ok: false,
        message: `lgtm: gh CLI ${versionLabel(version)} is older than the minimum required ${versionLabel(minVersion)}. Upgrade with your package manager or https://cli.github.com/.`,
      };
    }

    const authResult = runner.run(['auth', 'status']);
    if (authResult.code !== 0) {
      return {
        ok: false,
        message: `lgtm: no GitHub host is authenticated. Run "gh auth login" and retry. (${authResult.stderr.trim()})`,
      };
    }
    const github = parseGhAuthStatus(authResult.stdout).find((s) => s.host === REQUIRED_HOST);
    if (github === undefined) {
      return {
        ok: false,
        message: `lgtm: no authenticated account found for ${REQUIRED_HOST}. Run "gh auth login --hostname ${REQUIRED_HOST}" and retry.`,
      };
    }
    if (!github.scopes.includes(REQUIRED_SCOPE)) {
      return {
        ok: false,
        message: `lgtm: the ${REQUIRED_HOST} token for account ${github.account} is missing the "${REQUIRED_SCOPE}" scope (has: ${github.scopes.join(', ') || 'none'}). Run "gh auth refresh -h ${REQUIRED_HOST} -s ${REQUIRED_SCOPE}" and retry.`,
      };
    }
    return { ok: true };
  }

  export function main(runner: GhRunner = new SpawnGhRunner()): number {
    const result = runPreflightChecks(runner);
    if (result.ok) {
      process.stdout.write('lgtm: gh preflight OK\n');
      return 0;
    }
    process.stderr.write(`${result.message}\n`);
    return 1;
  }

  if (import.meta.main) process.exit(main());
  ```

- [ ] **Step 6: Run tests to verify they pass**

  Run: `node --test plugins/lgtm/tests/preflight.test.ts`
  Expected: PASS — all 16 tests, 0 failures.

- [ ] **Step 7: Verify the coverage gate**

  Run: `node --test --experimental-test-coverage --test-coverage-include='plugins/lgtm/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 plugins/lgtm/tests/preflight.test.ts`
  Expected: PASS — `gh.ts` at 100.00% lines and 100.00% functions
  (verified; branch sits at 76.00%, irrelevant since the repo's
  `npm run test` gate never checks branches). `preflight.ts` sits
  outside `scripts/lib/**` (a top-level script, like
  `session-start.ts`), so it is not itself coverage-gated.

- [ ] **Step 8: Confirm the repo-root suite, then hand off files for staging**

  Run: `npm run test`
  Expected: PASS, including these 16 tests — confirms Task 2 widened
  the root glob/coverage include correctly (a failure here while Step 7
  passed points at Task 2's `package.json`, not this task).

  This task's executor runs no git commands. Once Steps 1–7 and this
  step's `npm run test` pass cleanly, the orchestrator stages exactly
  the files listed in the task's frontmatter:

  - `plugins/lgtm/scripts/lib/gh.ts`
  - `plugins/lgtm/scripts/preflight.ts`
  - `plugins/lgtm/tests/preflight.test.ts`
