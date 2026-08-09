import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REVIEW_THREADS_QUERY, RESOLVE_REVIEW_THREAD_MUTATION,
  parseThreads, isResolvable, ThreadsParseError, type ReviewThread,
} from '../scripts/lib/threads.ts';
import { main } from '../scripts/resolve-threads.ts';
import type { GhRunner, GhResult } from '../scripts/lib/gh.ts';
import { marker } from '../scripts/lib/fingerprint.ts';

function graphqlBody(nodes: unknown[]): unknown {
  return { data: { repository: { pullRequest: { reviewThreads: { nodes } } } } };
}

test('the GraphQL documents request the exact fields this task depends on', () => {
  assert.match(REVIEW_THREADS_QUERY, /reviewThreads\(first: 100\)/);
  assert.match(REVIEW_THREADS_QUERY, /isResolved/);
  assert.match(REVIEW_THREADS_QUERY, /isOutdated/);
  assert.match(REVIEW_THREADS_QUERY, /comments\(first: 50\)/);
  assert.match(RESOLVE_REVIEW_THREAD_MUTATION, /resolveReviewThread\(input: \{ threadId: \$threadId \}\)/);
});

test('parseThreads maps a well-formed response, treating a deleted account as a null author', () => {
  const threads = parseThreads(graphqlBody([
    { id: 't1', isResolved: false, isOutdated: false, comments: { nodes: [
      { author: { login: 'leonardofalk' }, body: marker('aaaaaaaaaaaa') },
      { author: null, body: 'ghost reply' },
    ] } },
  ]));
  assert.deepEqual(threads, [{
    id: 't1', isResolved: false, isOutdated: false,
    comments: [
      { authorLogin: 'leonardofalk', body: marker('aaaaaaaaaaaa') },
      { authorLogin: null, body: 'ghost reply' },
    ],
  }]);
});

test('parseThreads rejects a response missing the reviewThreads path or a required field', () => {
  assert.throws(() => parseThreads({ data: { repository: { pullRequest: {} } } }), ThreadsParseError);
  assert.throws(() => parseThreads(graphqlBody([{ id: 't1', isOutdated: false, comments: { nodes: [] } }])), ThreadsParseError);
  assert.throws(() => parseThreads(graphqlBody([{ id: 42, isResolved: false, isOutdated: false, comments: { nodes: [] } }])), ThreadsParseError);
});

function thread(overrides: Partial<ReviewThread> = {}): ReviewThread {
  return {
    id: 't1', isResolved: false, isOutdated: false,
    comments: [{ authorLogin: 'leonardofalk', body: marker('aaaaaaaaaaaa') }],
    ...overrides,
  };
}

test('isResolvable is true only for an unresolved thread with a stale marker and no outside replies', () => {
  assert.equal(isResolvable(thread(), new Set(['aaaaaaaaaaaa']), 'leonardofalk'), true);
});

test('isResolvable is false when resolved, still live, unmarked, replied to by another author, or empty', () => {
  assert.equal(isResolvable(thread({ isResolved: true }), new Set(['aaaaaaaaaaaa']), 'leonardofalk'), false);
  assert.equal(isResolvable(thread(), new Set(['bbbbbbbbbbbb']), 'leonardofalk'), false);
  assert.equal(isResolvable(thread({ comments: [{ authorLogin: 'leonardofalk', body: 'plain reply' }] }), new Set(['aaaaaaaaaaaa']), 'leonardofalk'), false);
  assert.equal(isResolvable(thread({ comments: [
    { authorLogin: 'leonardofalk', body: marker('aaaaaaaaaaaa') },
    { authorLogin: 'octocat', body: 'still investigating' },
  ] }), new Set(['aaaaaaaaaaaa']), 'leonardofalk'), false);
  assert.equal(isResolvable(thread({ comments: [] }), new Set(['aaaaaaaaaaaa']), 'leonardofalk'), false);
});

function keyFor(args: string[]): string {
  if (args[0] === 'repo') return 'repo view';
  if (args[0] === 'pr') return 'pr view';
  if (args[0] === 'api' && args[1] === 'user') return 'api user';
  const q = args.find((a) => a.startsWith('query=')) ?? '';
  if (q.includes('ResolveReviewThread')) return `resolve:${(args.find((a) => a.startsWith('threadId=')) ?? '').slice('threadId='.length)}`;
  return 'fetch threads';
}

class FakeGhRunner implements GhRunner {
  private readonly responses: Record<string, GhResult>;
  constructor(responses: Record<string, GhResult>) {
    this.responses = responses;
  }
  run(args: string[]): GhResult {
    const response = this.responses[keyFor(args)];
    if (response === undefined) throw new Error(`FakeGhRunner: no canned response for "${keyFor(args)}"`);
    return response;
  }
}

const OK_REPO: GhResult = { code: 0, stdout: JSON.stringify({ owner: { login: 'leonardofalk' }, name: 'skills' }), stderr: '' };
const OK_PR: GhResult = { code: 0, stdout: JSON.stringify({ number: 42 }), stderr: '' };
const OK_USER: GhResult = { code: 0, stdout: 'leonardofalk\n', stderr: '' };

function capture(stream: 'stdout' | 'stderr', fn: () => number): { code: number; text: string } {
  let text = '';
  const orig = process[stream].write.bind(process[stream]);
  process[stream].write = ((chunk: string) => { text += chunk; return true; }) as typeof orig;
  try { return { code: fn(), text }; } finally { process[stream].write = orig; }
}

test('main exits 2 on any argv other than exactly --confirm, and 1 when --confirm is absent', () => {
  const runner = new FakeGhRunner({});
  assert.equal(main(['--bogus'], '{}', runner), 2);
  assert.equal(main(['--confirm', '--confirm'], '{}', runner), 2);
  const refused = capture('stderr', () => main([], '{}', runner));
  assert.equal(refused.code, 1);
  assert.match(refused.text, /refusing to run without --confirm/);
});

test('main exits 1 when stdin has no "toResolve" array of strings', () => {
  const runner = new FakeGhRunner({});
  const { code, text } = capture('stderr', () => main(['--confirm'], '{"toResolve": [1]}', runner));
  assert.equal(code, 1);
  assert.match(text, /toResolve/);
});

test('main resolves nothing and skips all gh calls when toResolve is empty', () => {
  const runner = new FakeGhRunner({});
  const { code, text } = capture('stdout', () => main(['--confirm'], '{"toResolve": []}', runner));
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(text), { resolved: 0 });
});

test('main exits 1 and reports stderr when gh repo view, gh pr view, or gh api user fails', () => {
  const base = { 'repo view': OK_REPO, 'pr view': OK_PR, 'api user': OK_USER };
  assert.equal(main(['--confirm'], '{"toResolve": ["aaaaaaaaaaaa"]}', new FakeGhRunner({ ...base, 'repo view': { code: 1, stdout: '', stderr: 'no repo' } })), 1);
  assert.equal(main(['--confirm'], '{"toResolve": ["aaaaaaaaaaaa"]}', new FakeGhRunner({ ...base, 'pr view': { code: 1, stdout: '', stderr: 'no pr' } })), 1);
  assert.equal(main(['--confirm'], '{"toResolve": ["aaaaaaaaaaaa"]}', new FakeGhRunner({ ...base, 'api user': { code: 1, stdout: '', stderr: 'no auth' } })), 1);
});

test('main exits 1 when the reviewThreads GraphQL response is malformed', () => {
  const runner = new FakeGhRunner({
    'repo view': OK_REPO, 'pr view': OK_PR, 'api user': OK_USER,
    'fetch threads': { code: 0, stdout: JSON.stringify({ data: {} }), stderr: '' },
  });
  assert.equal(main(['--confirm'], '{"toResolve": ["aaaaaaaaaaaa"]}', runner), 1);
});

test('main --confirm resolves the stale thread and reports {"resolved":1}, leaving a still-live thread untouched', () => {
  const body = graphqlBody([
    { id: 'ok', isResolved: false, isOutdated: false, comments: { nodes: [{ author: { login: 'leonardofalk' }, body: marker('aaaaaaaaaaaa') }] } },
    { id: 'live', isResolved: false, isOutdated: false, comments: { nodes: [{ author: { login: 'leonardofalk' }, body: marker('bbbbbbbbbbbb') }] } },
  ]);
  const runner = new FakeGhRunner({
    'repo view': OK_REPO, 'pr view': OK_PR, 'api user': OK_USER,
    'fetch threads': { code: 0, stdout: JSON.stringify(body), stderr: '' },
    'resolve:ok': { code: 0, stdout: '', stderr: '' },
  });
  const { code, text } = capture('stdout', () => main(['--confirm'], '{"toResolve": ["aaaaaaaaaaaa"]}', runner));
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(text), { resolved: 1 });
});

test('main reports a partial resolve and exits 1 when a mutation fails', () => {
  const body = graphqlBody([
    { id: 'ok', isResolved: false, isOutdated: false, comments: { nodes: [{ author: { login: 'leonardofalk' }, body: marker('aaaaaaaaaaaa') }] } },
    { id: 'stuck', isResolved: false, isOutdated: false, comments: { nodes: [{ author: { login: 'leonardofalk' }, body: marker('bbbbbbbbbbbb') }] } },
  ]);
  const runner = new FakeGhRunner({
    'repo view': OK_REPO, 'pr view': OK_PR, 'api user': OK_USER,
    'fetch threads': { code: 0, stdout: JSON.stringify(body), stderr: '' },
    'resolve:ok': { code: 0, stdout: '', stderr: '' },
    'resolve:stuck': { code: 1, stdout: '', stderr: 'already resolved by someone else' },
  });
  const { code, text } = capture('stdout', () => main(['--confirm'], '{"toResolve": ["aaaaaaaaaaaa", "bbbbbbbbbbbb"]}', runner));
  assert.equal(code, 1);
  assert.deepEqual(JSON.parse(text), { resolved: 1 });
});
