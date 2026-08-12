import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GhResult, GhRunner } from '../scripts/lib/github-query.ts';
import { resolveMany } from '../scripts/lib/github-query.ts';

const REPO_VIEW_JSON = JSON.stringify({ nameWithOwner: 'acme/widgets' });

const ISSUE_LIST_JSON = JSON.stringify([
  {
    number: 42,
    title: 'Add dark mode toggle',
    body: 'Users have asked for a dark mode toggle in settings.',
    url: 'https://github.com/acme/widgets/issues/42',
    comments: [
      { author: { login: 'alice' }, body: '+1 from team', createdAt: '2026-01-01T00:00:00Z' },
      { author: { login: 'bob' }, body: 'Can we ship behind a flag?', createdAt: '2026-01-02T00:00:00Z' },
    ],
  },
  {
    number: 43,
    title: 'Support keyboard shortcuts',
    body: 'Power users want keyboard shortcuts for common actions.',
    url: 'https://github.com/acme/widgets/issues/43',
    comments: [],
  },
]);

const EXPECTED_ITEMS = [
  {
    ref: 'acme/widgets#42',
    title: 'Add dark mode toggle',
    body: 'Users have asked for a dark mode toggle in settings.',
    comments: ['+1 from team', 'Can we ship behind a flag?'],
    url: 'https://github.com/acme/widgets/issues/42',
  },
  {
    ref: 'acme/widgets#43',
    title: 'Support keyboard shortcuts',
    body: 'Power users want keyboard shortcuts for common actions.',
    comments: [],
    url: 'https://github.com/acme/widgets/issues/43',
  },
];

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
  if (args[0] === 'issue' && args[1] === 'list') return ok(ISSUE_LIST_JSON);
  return { code: 1, stdout: '', stderr: `unexpected gh invocation: ${args.join(' ')}` };
};

test('resolveMany resolves a query with no repo: qualifier against the current repo', async () => {
  const { gh, calls } = recordingGh(happyRoutes);
  const result = await resolveMany('is:open label:bug', gh);
  assert.deepEqual(result, EXPECTED_ITEMS);
  assert.deepEqual(calls, [
    ['repo', 'view', '--json', 'nameWithOwner'],
    ['issue', 'list', '--search', 'is:open label:bug', '--json', 'number,title,body,comments,url'],
  ]);
});

test('resolveMany succeeds when the query repo: qualifier matches the current repo', async () => {
  const { gh, calls } = recordingGh(happyRoutes);
  const result = await resolveMany('repo:acme/widgets is:open', gh);
  assert.deepEqual(result, EXPECTED_ITEMS);
  assert.deepEqual(calls[1], [
    'issue', 'list', '--search', 'repo:acme/widgets is:open', '--json', 'number,title,body,comments,url',
  ]);
});

test('resolveMany throws when the query repo: qualifier targets a different repo', async () => {
  const { gh } = recordingGh(happyRoutes);
  await assert.rejects(
    () => resolveMany('repo:other-owner/other-repo is:open', gh),
    /targets other-owner\/other-repo, but Synapse was invoked in acme\/widgets/,
  );
});

test('resolveMany logs and skips a malformed item instead of throwing', async () => {
  const malformedListJson = JSON.stringify([
    { number: 42, body: 'no title here', url: 'https://github.com/acme/widgets/issues/42', comments: [] },
    {
      number: 43,
      title: 'Support keyboard shortcuts',
      body: 'Power users want keyboard shortcuts for common actions.',
      url: 'https://github.com/acme/widgets/issues/43',
      comments: [],
    },
  ]);
  const { gh } = recordingGh((args) => {
    if (args[0] === 'repo') return ok(REPO_VIEW_JSON);
    return ok(malformedListJson);
  });
  const originalConsoleError = console.error;
  const loggedMessages: string[] = [];
  console.error = (message: string) => { loggedMessages.push(message); };
  try {
    const result = await resolveMany('is:open', gh);
    assert.deepEqual(result, [EXPECTED_ITEMS[1]]);
    assert.equal(loggedMessages.length, 1);
    assert.match(loggedMessages[0], /acme\/widgets#42/);
  } finally {
    console.error = originalConsoleError;
  }
});

test('resolveMany returns an empty array when gh issue list has no results', async () => {
  const { gh } = recordingGh((args) => {
    if (args[0] === 'repo') return ok(REPO_VIEW_JSON);
    return ok(JSON.stringify([]));
  });
  const result = await resolveMany('is:open label:nonexistent', gh);
  assert.deepEqual(result, []);
});

test('resolveMany throws when gh repo view fails', async () => {
  const { gh } = recordingGh(() => ({ code: 1, stdout: '', stderr: 'not a git repository' }));
  await assert.rejects(
    () => resolveMany('is:open', gh),
    /gh repo view failed \(exit 1\): not a git repository/,
  );
});

test('resolveMany throws when gh issue list fails', async () => {
  const { gh } = recordingGh((args) => {
    if (args[0] === 'repo') return ok(REPO_VIEW_JSON);
    return { code: 1, stdout: '', stderr: 'HTTP 422: Validation Failed' };
  });
  await assert.rejects(
    () => resolveMany('bad:qualifier', gh),
    /gh issue list failed \(exit 1\): HTTP 422: Validation Failed/,
  );
});
