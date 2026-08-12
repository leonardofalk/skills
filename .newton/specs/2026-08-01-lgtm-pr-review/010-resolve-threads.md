---
task: 10
slug: resolve-threads
requires: [3, 7]
status: done
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/threads.ts
  - plugins/lgtm/scripts/resolve-threads.ts
  - plugins/lgtm/tests/threads.test.ts
---

# Task Ten — Resolve Threads

Read `000-overview.md` first — especially Decision 14 and the
GraphQL-only note under "Entry-state notes for executors". Also read
task 012's `## Interfaces` section (already on disk): it fixes this
script's exact argv/stdin/stdout contract, so nothing about that
contract is this task's own choice to make.

## Scope

Tidy away findings that were fixed, without ever touching a thread a
human is still talking in. Thread resolution is GraphQL-only
(`resolveReviewThread`) — REST cannot do it — reached through
`gh api graphql -f query='...' -F ...`, available in `gh` 2.97.0.

`lib/threads.ts` is pure: the two GraphQL documents, a validating
parser, and the Decision 14 guard. `scripts/resolve-threads.ts` is the
only impure piece — it owns the `gh` calls, via task 3's injectable
`GhRunner` triad.

## Interfaces

**`plugins/lgtm/scripts/lib/threads.ts`** — pure, no I/O. Imports only
`parseMarkers` from task 7's `scripts/lib/fingerprint.ts` (the single
owner of the `<!-- lgtm:v1:<fp> -->` marker format); never reimplements
marker parsing.

```ts
export const REVIEW_THREADS_QUERY: string;
export const RESOLVE_REVIEW_THREAD_MUTATION: string;
export interface ReviewThreadComment { authorLogin: string | null; body: string }
export interface ReviewThread { id: string; isResolved: boolean; isOutdated: boolean; comments: ReviewThreadComment[] }
export class ThreadsParseError extends Error {}
export function parseThreads(json: unknown): ReviewThread[];
export function isResolvable(thread: ReviewThread, staleFingerprints: ReadonlySet<string>, selfLogin: string): boolean;
```

`isResolvable` returns `true` only when: the thread is not already
resolved; its first comment's marker fingerprint is present in
`staleFingerprints` (the finding it reported is no longer live); and
**every** comment in the thread — not just the first — was authored by
`selfLogin`. One reply from anyone else means a live human
conversation, and the thread is left alone (Decision 14).

**`plugins/lgtm/scripts/resolve-threads.ts`** — reuses task 3's
`GhRunner` / `GhResult` / `SpawnGhRunner` triad exactly as `lib/gh.ts`
exports it. It never imports `preflight.ts`, `parseGhVersion`,
`parseGhAuthStatus`, `compareVersions`, `GhVersion` or `GhAuthStatus` —
those are preflight-only per task 3.

```ts
export function main(argv: string[], stdinText: string, runner: GhRunner = new SpawnGhRunner()): number;
```

CLI contract, fixed by task 012's `## Interfaces` (already on disk —
this task conforms to it, not the other way round):

```
node resolve-threads.ts --confirm
```

- stdin is the verbatim stdout of `aggregate.ts` (task 8); only its
  `toResolve: string[]` field is read — the stale finding fingerprints
  a re-run no longer produced.
- `argv` containing any token other than `--confirm`, or more than
  one token (so `['--confirm', '--confirm']` too) → exit 2, usage to
  stderr, no stdin read, no `gh` call. The entry point gates argv
  before `readFileSync(0)`, so a bad invocation never blocks on an
  unpiped stdin.
- `argv` empty (`--confirm` absent) → exit 1, refuses before touching
  `gh` or stdin (Decision 17: no dry-run side channel; mirrors task
  9's `submit-review.ts`, which also "refuses and exits nonzero"
  without it).
- Exit 1 on a malformed stdin shape, a failing `gh repo view` / `gh pr
  view` / `gh api user` / `gh api graphql` call, or a GraphQL response
  that fails `parseThreads`.
- `toResolve: []` short-circuits to `{"resolved": 0}`, exit 0, without
  any `gh` call at all.
- Otherwise: exit 0 once every resolvable thread's mutation succeeds,
  exit 1 if any fails. `stdout` is `{"resolved": <n>}` either way —
  task 012 only relays the count, never a failure list.
- Owner/repo/PR are never passed as flags: `aggregate.ts`'s stdout
  carries no `pr` field, so they are resolved via `gh repo view --json
  owner,name` and `gh pr view --json number`, both of which
  auto-detect from the current checkout.

## Steps

- [ ] **Step 1: Write `plugins/lgtm/tests/threads.test.ts` (failing test)**

  ```ts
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
    constructor(private readonly responses: Record<string, GhResult>) {}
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
  ```

- [ ] **Step 2: Run it — it must fail on the first missing module**

  Run: `node --test plugins/lgtm/tests/threads.test.ts`
  Expected: FAIL — process exits non-zero, printing
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../plugins/lgtm/scripts/lib/threads.ts' imported from
  '.../plugins/lgtm/tests/threads.test.ts'`.

- [ ] **Step 3: Implement `plugins/lgtm/scripts/lib/threads.ts`**

  ```ts
  import { parseMarkers } from './fingerprint.ts';

  export const REVIEW_THREADS_QUERY = `query ReviewThreads($owner: String!, $repo: String!, $number: Int!) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        reviewThreads(first: 100) {
          nodes {
            id
            isResolved
            isOutdated
            comments(first: 50) {
              nodes {
                author { login }
                body
              }
            }
          }
        }
      }
    }
  }`;

  export const RESOLVE_REVIEW_THREAD_MUTATION = `mutation ResolveReviewThread($threadId: ID!) {
    resolveReviewThread(input: { threadId: $threadId }) {
      thread { id isResolved }
    }
  }`;

  export interface ReviewThreadComment {
    authorLogin: string | null;
    body: string;
  }
  export interface ReviewThread {
    id: string;
    isResolved: boolean;
    isOutdated: boolean;
    comments: ReviewThreadComment[];
  }

  export class ThreadsParseError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'ThreadsParseError';
    }
  }

  function record(value: unknown, path: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null) throw new ThreadsParseError(`expected an object at ${path}`);
    return value as Record<string, unknown>;
  }
  function str(value: unknown, path: string): string {
    if (typeof value !== 'string') throw new ThreadsParseError(`expected a string at ${path}`);
    return value;
  }
  function bool(value: unknown, path: string): boolean {
    if (typeof value !== 'boolean') throw new ThreadsParseError(`expected a boolean at ${path}`);
    return value;
  }

  function toComment(node: unknown, path: string): ReviewThreadComment {
    const c = record(node, path);
    const author = c.author;
    const authorLogin = author === null || author === undefined
      ? null
      : str(record(author, `${path}.author`).login, `${path}.author.login`);
    return { authorLogin, body: str(c.body, `${path}.body`) };
  }

  function toThread(node: unknown, path: string): ReviewThread {
    const t = record(node, path);
    const commentNodes = record(t.comments, `${path}.comments`).nodes;
    if (!Array.isArray(commentNodes)) throw new ThreadsParseError(`expected an array at ${path}.comments.nodes`);
    return {
      id: str(t.id, `${path}.id`),
      isResolved: bool(t.isResolved, `${path}.isResolved`),
      isOutdated: bool(t.isOutdated, `${path}.isOutdated`),
      comments: commentNodes.map((n, i) => toComment(n, `${path}.comments.nodes[${i}]`)),
    };
  }

  /** Validates and reshapes the raw `gh api graphql` JSON for REVIEW_THREADS_QUERY. Throws ThreadsParseError on any unexpected shape — external data is never trusted. */
  export function parseThreads(json: unknown): ReviewThread[] {
    const root = record(json, 'root');
    const pullRequest = record(record(record(root.data, 'data').repository, 'data.repository').pullRequest, 'data.repository.pullRequest');
    const nodes = record(pullRequest.reviewThreads, 'data.repository.pullRequest.reviewThreads').nodes;
    if (!Array.isArray(nodes)) throw new ThreadsParseError('expected an array at data.repository.pullRequest.reviewThreads.nodes');
    return nodes.map((n, i) => toThread(n, `data.repository.pullRequest.reviewThreads.nodes[${i}]`));
  }

  /**
   * Decision 14 guard: a thread may be auto-resolved only when it is
   * not already resolved, its first comment's marker fingerprint is
   * stale (task 7's `parseMarkers`), and every comment in the thread —
   * not just the first — was authored by the account this script runs
   * as. A single reply from anyone else means a live human
   * conversation, and the thread is left alone.
   */
  export function isResolvable(thread: ReviewThread, staleFingerprints: ReadonlySet<string>, selfLogin: string): boolean {
    if (thread.isResolved) return false;
    const first = thread.comments[0];
    if (first === undefined) return false;
    const [fingerprint] = parseMarkers(first.body);
    if (fingerprint === undefined || !staleFingerprints.has(fingerprint)) return false;
    return thread.comments.every((c) => c.authorLogin === selfLogin);
  }
  ```

- [ ] **Step 4: Run it again — it must still fail, now on `resolve-threads.ts`**

  Run: `node --test plugins/lgtm/tests/threads.test.ts`
  Expected: FAIL — `threads.ts` now resolves, so the failure boundary
  moves forward one module: `Error [ERR_MODULE_NOT_FOUND]: Cannot find
  module '.../plugins/lgtm/scripts/resolve-threads.ts' imported from
  '.../plugins/lgtm/tests/threads.test.ts'`.

- [ ] **Step 5: Implement `plugins/lgtm/scripts/resolve-threads.ts`**

  ```ts
  import { readFileSync } from 'node:fs';
  import { SpawnGhRunner, type GhRunner } from './lib/gh.ts';
  import {
    REVIEW_THREADS_QUERY, RESOLVE_REVIEW_THREAD_MUTATION,
    parseThreads, isResolvable, ThreadsParseError, type ReviewThread,
  } from './lib/threads.ts';

  function fail(message: string, code: number): number {
    process.stderr.write(`resolve-threads: ${message}\n`);
    return code;
  }

  /** 0 when argv is exactly ['--confirm']; otherwise the exit code (2 usage, 1 refusal) after writing stderr. */
  function checkArgv(argv: string[]): number {
    if (argv.length > 1 || argv.some((a) => a !== '--confirm')) return fail('usage: resolve-threads.ts --confirm (reads aggregate.ts JSON on stdin)', 2);
    if (!argv.includes('--confirm')) return fail('refusing to run without --confirm; this mutates GitHub review threads', 1);
    return 0;
  }

  function readToResolve(stdinText: string): string[] {
    const parsed = JSON.parse(stdinText) as { toResolve?: unknown };
    if (!Array.isArray(parsed.toResolve) || !parsed.toResolve.every((v) => typeof v === 'string')) {
      throw new Error('expected a "toResolve" array of fingerprint strings on stdin');
    }
    return parsed.toResolve;
  }

  function parseRepoView(stdout: string): { owner: string; repo: string } {
    const parsed = JSON.parse(stdout) as { owner?: { login?: unknown }; name?: unknown };
    const owner = parsed.owner?.login;
    if (typeof owner !== 'string' || typeof parsed.name !== 'string') {
      throw new Error('gh repo view returned an unexpected shape');
    }
    return { owner, repo: parsed.name };
  }

  function parsePrNumber(stdout: string): number {
    const parsed = JSON.parse(stdout) as { number?: unknown };
    if (typeof parsed.number !== 'number') throw new Error('gh pr view returned an unexpected shape');
    return parsed.number;
  }

  export function main(argv: string[], stdinText: string, runner: GhRunner = new SpawnGhRunner()): number {
    const argvCode = checkArgv(argv);
    if (argvCode !== 0) return argvCode;

    let toResolve: string[];
    try {
      toResolve = readToResolve(stdinText);
    } catch (e) {
      return fail((e as Error).message, 1);
    }
    if (toResolve.length === 0) {
      process.stdout.write(`${JSON.stringify({ resolved: 0 })}\n`);
      return 0;
    }
    const staleFingerprints = new Set(toResolve);

    const repoResult = runner.run(['repo', 'view', '--json', 'owner,name']);
    if (repoResult.code !== 0) return fail(`gh repo view failed: ${repoResult.stderr}`, 1);
    let owner: string, repo: string;
    try {
      ({ owner, repo } = parseRepoView(repoResult.stdout));
    } catch (e) {
      return fail((e as Error).message, 1);
    }

    const prResult = runner.run(['pr', 'view', '--json', 'number']);
    if (prResult.code !== 0) return fail(`gh pr view failed: ${prResult.stderr}`, 1);
    let prNumber: number;
    try {
      prNumber = parsePrNumber(prResult.stdout);
    } catch (e) {
      return fail((e as Error).message, 1);
    }

    const userResult = runner.run(['api', 'user', '--jq', '.login']);
    if (userResult.code !== 0) return fail(`gh api user failed: ${userResult.stderr}`, 1);
    const selfLogin = userResult.stdout.trim();

    const threadsResult = runner.run(['api', 'graphql', '-f', `query=${REVIEW_THREADS_QUERY}`, '-f', `owner=${owner}`, '-f', `repo=${repo}`, '-F', `number=${prNumber}`]);
    if (threadsResult.code !== 0) return fail(`gh api graphql (fetch threads) failed: ${threadsResult.stderr}`, 1);

    let threads: ReviewThread[];
    try {
      threads = parseThreads(JSON.parse(threadsResult.stdout));
    } catch (e) {
      if (e instanceof ThreadsParseError || e instanceof SyntaxError) return fail((e as Error).message, 1);
      throw e;
    }

    const resolvable = threads.filter((t) => isResolvable(t, staleFingerprints, selfLogin));
    let resolved = 0;
    for (const thread of resolvable) {
      const mutation = runner.run(['api', 'graphql', '-f', `query=${RESOLVE_REVIEW_THREAD_MUTATION}`, '-f', `threadId=${thread.id}`]);
      if (mutation.code === 0) resolved += 1;
      else process.stderr.write(`resolve-threads: failed to resolve thread ${thread.id}: ${mutation.stderr}\n`);
    }
    process.stdout.write(`${JSON.stringify({ resolved })}\n`);
    return resolved === resolvable.length ? 0 : 1;
  }

  if (import.meta.main) {
    // Gate argv before readFileSync(0): a bad invocation must exit without
    // reading stdin, which would block forever when nothing is piped in.
    const argv = process.argv.slice(2);
    const argvCode = checkArgv(argv);
    process.exit(argvCode !== 0 ? argvCode : main(argv, readFileSync(0, 'utf8')));
  }
  ```

- [ ] **Step 6: Run the full test file — it must pass**

  Run: `node --test plugins/lgtm/tests/threads.test.ts`
  Expected: PASS — all 12 tests, 0 failures.

- [ ] **Step 7: Verify the coverage gate on `threads.ts` alone**

  Run: `node --test --experimental-test-coverage --test-coverage-include='plugins/lgtm/scripts/lib/threads.ts' --test-coverage-lines=95 --test-coverage-functions=95 plugins/lgtm/tests/threads.test.ts`
  Expected: PASS — `threads.ts` at 100.00% lines and 100.00%
  functions. The include glob is deliberately narrowed to this one
  file, not the `scripts/lib/**` wildcard: this test file never
  exercises `SpawnGhRunner` (it always injects `FakeGhRunner`), so a
  wildcard run would misreport `gh.ts` as under-covered here — that
  module's own coverage is task 3's responsibility and is proven by
  `preflight.test.ts`. `resolve-threads.ts` sits outside
  `scripts/lib/**`, like `preflight.ts`, so it is never itself
  coverage-gated.

- [ ] **Step 8: Run the repo-root suite, then hand off files for staging**

  Run: `npm run test`
  Expected: PASS, no failing tests. A failure here while Step 7 passed
  points at a different task (Task 2's coverage glob, or a
  not-yet-landed sibling task's file this run's glob also picked up),
  not at this task's own logic.

  This task's executor never runs git. Once this step passes, report
  this task's `files:` list (already in this task's own frontmatter)
  for the orchestrator to stage and commit:

  - `plugins/lgtm/scripts/lib/threads.ts`
  - `plugins/lgtm/scripts/resolve-threads.ts`
  - `plugins/lgtm/tests/threads.test.ts`
