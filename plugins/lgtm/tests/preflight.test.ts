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
