import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GhResult, GhRunner } from '../scripts/lib/github-issue.ts';
import { runIntake, main } from '../scripts/intake.ts';

const REPO_VIEW_JSON = JSON.stringify({ nameWithOwner: 'acme/widgets', defaultBranchRef: { name: 'main' } });
const PROTECTION_JSON = JSON.stringify({ required_pull_request_reviews: { required_approving_review_count: 1 } });
const ISSUE_VIEW_JSON = JSON.stringify({
  title: 'Add dark mode toggle',
  body: 'Users have asked for a dark mode toggle in settings.',
  url: 'https://github.com/acme/widgets/issues/42',
  comments: [{ author: { login: 'alice' }, body: '+1 from the team', createdAt: '2026-01-01T00:00:00Z' }],
});
const EXPECTED_ISSUE_ITEM = {
  ref: 'acme/widgets#42',
  title: 'Add dark mode toggle',
  body: 'Users have asked for a dark mode toggle in settings.',
  comments: ['+1 from the team'],
  url: 'https://github.com/acme/widgets/issues/42',
};
const ISSUE_LIST_JSON = JSON.stringify([{
  number: 43,
  title: 'Support keyboard shortcuts',
  body: 'Power users want keyboard shortcuts for common actions.',
  url: 'https://github.com/acme/widgets/issues/43',
  comments: [],
}]);
const EXPECTED_QUERY_ITEMS = [{
  ref: 'acme/widgets#43',
  title: 'Support keyboard shortcuts',
  body: 'Power users want keyboard shortcuts for common actions.',
  comments: [],
  url: 'https://github.com/acme/widgets/issues/43',
}];

const ok = (stdout: string): GhResult => ({ code: 0, stdout, stderr: '' });

function recordingGh(respond: (args: string[]) => GhResult): { gh: GhRunner; calls: string[][] } {
  const calls: string[][] = [];
  const gh: GhRunner = async (args) => {
    calls.push(args);
    return respond(args);
  };
  return { gh, calls };
}

const happyRoutes = (args: string[]): GhResult => {
  if (args[0] === 'repo' && args[1] === 'view') return ok(REPO_VIEW_JSON);
  if (args[0] === 'api') return ok(PROTECTION_JSON);
  if (args[0] === 'issue' && args[1] === 'view') return ok(ISSUE_VIEW_JSON);
  if (args[0] === 'issue' && args[1] === 'list') return ok(ISSUE_LIST_JSON);
  return { code: 1, stdout: '', stderr: `unexpected gh invocation: ${args.join(' ')}` };
};

test('main returns 1, writes the preflight refusal to stderr, and never calls gh issue view/list', async () => {
  const { gh, calls } = recordingGh((args) => {
    if (args[0] === 'repo' && args[1] === 'view') return ok(REPO_VIEW_JSON);
    if (args[0] === 'api') return { code: 1, stdout: '', stderr: 'HTTP 404: Branch not protected' };
    return { code: 1, stdout: '', stderr: `unexpected gh invocation: ${args.join(' ')}` };
  });
  const chunks: string[] = [];
  const originalWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string) => { chunks.push(String(chunk)); return true; }) as typeof process.stderr.write;
  try {
    const code = await main(['42'], gh);
    assert.equal(code, 1);
    assert.equal(chunks.length, 1);
    assert.match(chunks[0], /required-approval branch protection/);
  } finally {
    process.stderr.write = originalWrite;
  }
  assert.deepEqual(calls, [
    ['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef'],
    ['api', 'repos/acme/widgets/branches/main/protection'],
  ]);
});

const SINGLE_REF_FORMS: Array<[string, string]> = [
  ['bare issue number', '42'],
  ['"owner/repo#N"', 'acme/widgets#42'],
  ['a full github.com issue URL', 'https://github.com/acme/widgets/issues/42'],
];
for (const [label, ref] of SINGLE_REF_FORMS) {
  test(`runIntake routes ${label} to resolveOne, not resolveMany`, async () => {
    const { gh, calls } = recordingGh(happyRoutes);
    const result = await runIntake(ref, gh);
    assert.deepEqual(result, { items: [EXPECTED_ISSUE_ITEM] });
    assert.ok(calls.some((c) => c[0] === 'issue' && c[1] === 'view'));
    assert.ok(!calls.some((c) => c[0] === 'issue' && c[1] === 'list'));
  });
}

test('runIntake routes a query-shaped input to resolveMany, not resolveOne', async () => {
  const { gh, calls } = recordingGh(happyRoutes);
  const result = await runIntake('is:open label:bug', gh);
  assert.deepEqual(result, { items: EXPECTED_QUERY_ITEMS });
  assert.ok(calls.some((c) => c[0] === 'issue' && c[1] === 'list'));
  assert.ok(!calls.some((c) => c[0] === 'issue' && c[1] === 'view'));
});

test('main prints { items } as pretty JSON to stdout and returns 0 on success', async () => {
  const { gh } = recordingGh(happyRoutes);
  const chunks: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string) => { chunks.push(String(chunk)); return true; }) as typeof process.stdout.write;
  try {
    const code = await main(['42'], gh);
    assert.equal(code, 0);
    assert.deepEqual(chunks, [`${JSON.stringify({ items: [EXPECTED_ISSUE_ITEM] }, null, 2)}\n`]);
  } finally {
    process.stdout.write = originalWrite;
  }
});
