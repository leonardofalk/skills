import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GhResult, GhRunner } from '../scripts/lib/github-issue.ts';
import { resolveOne } from '../scripts/lib/github-issue.ts';

const REPO_VIEW_JSON = JSON.stringify({ nameWithOwner: 'acme/widgets' });

const ISSUE_VIEW_JSON = JSON.stringify({
  title: 'Add dark mode toggle',
  body: 'Users have asked for a dark mode toggle in settings.',
  url: 'https://github.com/acme/widgets/issues/42',
  comments: [
    { author: { login: 'alice' }, body: '+1 from the team', createdAt: '2026-01-01T00:00:00Z' },
    { author: { login: 'bob' }, body: 'Can we ship this behind a flag?', createdAt: '2026-01-02T00:00:00Z' },
  ],
});

const EXPECTED_ITEM = {
  ref: 'acme/widgets#42',
  title: 'Add dark mode toggle',
  body: 'Users have asked for a dark mode toggle in settings.',
  comments: ['+1 from the team', 'Can we ship this behind a flag?'],
  url: 'https://github.com/acme/widgets/issues/42',
};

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
  if (args[0] === 'issue' && args[1] === 'view') return ok(ISSUE_VIEW_JSON);
  return { code: 1, stdout: '', stderr: `unexpected gh invocation: ${args.join(' ')}` };
};

test('resolveOne resolves a bare issue number against the current repo', async () => {
  const { gh, calls } = recordingGh(happyRoutes);
  const result = await resolveOne('42', gh);
  assert.deepEqual(result, EXPECTED_ITEM);
  assert.deepEqual(calls, [
    ['repo', 'view', '--json', 'nameWithOwner'],
    ['issue', 'view', '42', '--repo', 'acme/widgets', '--json', 'title,body,comments,url'],
  ]);
});

test('resolveOne resolves an "owner/repo#N" ref matching the current repo', async () => {
  const { gh, calls } = recordingGh(happyRoutes);
  const result = await resolveOne('acme/widgets#42', gh);
  assert.deepEqual(result, EXPECTED_ITEM);
  assert.deepEqual(calls[1], ['issue', 'view', '42', '--repo', 'acme/widgets', '--json', 'title,body,comments,url']);
});

test('resolveOne resolves a full github.com issue URL matching the current repo', async () => {
  const { gh, calls } = recordingGh(happyRoutes);
  const result = await resolveOne('https://github.com/acme/widgets/issues/42', gh);
  assert.deepEqual(result, EXPECTED_ITEM);
  assert.deepEqual(calls[1], ['issue', 'view', '42', '--repo', 'acme/widgets', '--json', 'title,body,comments,url']);
});

test('resolveOne throws naming both repos when the ref targets a different repo', async () => {
  const { gh } = recordingGh(happyRoutes);
  await assert.rejects(
    () => resolveOne('other-owner/other-repo#7', gh),
    /targets other-owner\/other-repo, but Synapse was invoked in acme\/widgets/,
  );
});

test('resolveOne throws on a ref matching none of the three accepted forms', async () => {
  const { gh } = recordingGh(happyRoutes);
  await assert.rejects(
    () => resolveOne('not-a-valid-ref', gh),
    /could not parse ref "not-a-valid-ref"/,
  );
});

test('resolveOne throws when gh repo view fails', async () => {
  const { gh } = recordingGh(() => ({ code: 1, stdout: '', stderr: 'not a git repository' }));
  await assert.rejects(
    () => resolveOne('42', gh),
    /gh repo view failed \(exit 1\): not a git repository/,
  );
});

test('resolveOne throws when gh issue view fails', async () => {
  const { gh } = recordingGh((args) => {
    if (args[0] === 'repo') return ok(REPO_VIEW_JSON);
    return { code: 1, stdout: '', stderr: 'HTTP 404: Not Found' };
  });
  await assert.rejects(
    () => resolveOne('42', gh),
    /gh issue view failed \(exit 1\): HTTP 404: Not Found/,
  );
});

test('resolveOne throws when gh issue view returns a shape that fails isDemandItem', async () => {
  const { gh } = recordingGh((args) => {
    if (args[0] === 'repo') return ok(REPO_VIEW_JSON);
    // "body" is missing entirely — simulates gh's JSON shape changing underneath us.
    return ok(JSON.stringify({ title: 'x', url: 'https://github.com/acme/widgets/issues/42', comments: [] }));
  });
  await assert.rejects(
    () => resolveOne('42', gh),
    /does not satisfy DemandItem for acme\/widgets#42/,
  );
});
