import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPreflightChecks, main, type GhResult, type GhRunner } from '../scripts/preflight.ts';

const ok = (stdout: string): GhResult => ({ code: 0, stdout, stderr: '' });

function recordingGh(respond: (args: string[]) => GhResult): { gh: GhRunner; calls: string[][] } {
  const calls: string[][] = [];
  const gh: GhRunner = async (args) => {
    calls.push(args);
    return respond(args);
  };
  return { gh, calls };
}

const REPO_VIEW_JSON = JSON.stringify({
  nameWithOwner: 'acme/widgets',
  defaultBranchRef: { name: 'main' },
});

function protectedRoutes(reviewCount: number | null | undefined): (args: string[]) => GhResult {
  return (args) => {
    if (args[0] === 'repo' && args[1] === 'view') return ok(REPO_VIEW_JSON);
    if (args[0] === 'api') {
      return ok(
        JSON.stringify({
          required_pull_request_reviews:
            reviewCount === undefined ? undefined : { required_approving_review_count: reviewCount },
        }),
      );
    }
    return { code: 1, stdout: '', stderr: `unexpected gh invocation: ${args.join(' ')}` };
  };
}

test('runPreflightChecks returns ok when default branch requires >= 1 approving review', async () => {
  const { gh, calls } = recordingGh(protectedRoutes(1));
  const result = await runPreflightChecks(gh);
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(calls, [
    ['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef'],
    ['api', 'repos/acme/widgets/branches/main/protection'],
  ]);
});

test('runPreflightChecks refuses when branch has no protection configured (404)', async () => {
  const { gh } = recordingGh((args) => {
    if (args[0] === 'repo' && args[1] === 'view') return ok(REPO_VIEW_JSON);
    return { code: 1, stdout: '', stderr: 'HTTP 404: Branch not protected' };
  });
  const result = await runPreflightChecks(gh);
  assert.equal(result.ok, false);
  assert.match(result.message ?? '', /acme\/widgets/);
  assert.match(result.message ?? '', /"main"/);
  assert.match(result.message ?? '', /required-approval branch protection/);
});

test('runPreflightChecks refuses when protection exists but omits required_approving_review_count', async () => {
  const { gh } = recordingGh(protectedRoutes(undefined));
  const result = await runPreflightChecks(gh);
  assert.equal(result.ok, false);
  assert.match(result.message ?? '', /required-approval branch protection/);
});

test('runPreflightChecks refuses when required_approving_review_count is 0', async () => {
  const { gh } = recordingGh(protectedRoutes(0));
  const result = await runPreflightChecks(gh);
  assert.equal(result.ok, false);
  assert.match(result.message ?? '', /required-approval branch protection/);
});

test('runPreflightChecks fails loudly on a non-404 gh api error, quoting real stderr', async () => {
  const { gh } = recordingGh((args) => {
    if (args[0] === 'repo' && args[1] === 'view') return ok(REPO_VIEW_JSON);
    return { code: 1, stdout: '', stderr: 'HTTP 500: Internal Server Error' };
  });
  const result = await runPreflightChecks(gh);
  assert.equal(result.ok, false);
  assert.match(result.message ?? '', /HTTP 500: Internal Server Error/);
});

test('runPreflightChecks fails loudly when gh repo view itself fails', async () => {
  const { gh } = recordingGh(() => ({ code: 1, stdout: '', stderr: 'not a git repository' }));
  const result = await runPreflightChecks(gh);
  assert.equal(result.ok, false);
  assert.match(result.message ?? '', /not a git repository/);
});

test('main writes success message to stdout and returns 0', async () => {
  const { gh } = recordingGh(protectedRoutes(2));
  const chunks: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  try {
    const code = await main(gh);
    assert.equal(code, 0);
    assert.deepEqual(chunks, ['synapse: branch protection OK\n']);
  } finally {
    process.stdout.write = originalWrite;
  }
});

test('main writes remediation message to stderr and returns 1', async () => {
  const { gh } = recordingGh((args) => {
    if (args[0] === 'repo' && args[1] === 'view') return ok(REPO_VIEW_JSON);
    return { code: 1, stdout: '', stderr: 'HTTP 404: Branch not protected' };
  });
  const chunks: string[] = [];
  const originalWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    const code = await main(gh);
    assert.equal(code, 1);
    assert.equal(chunks.length, 1);
    assert.match(chunks[0], /required-approval branch protection/);
  } finally {
    process.stderr.write = originalWrite;
  }
});
