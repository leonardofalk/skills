---
task: 4
slug: github-query-adapter
requires: [2]
status: done
model: sonnet
effort: medium
skills: []
files:
  - plugins/synapse/scripts/lib/github-query.ts
  - plugins/synapse/tests/github-query.test.ts
---

# Task Four — GitHub query adapter

Read `000-overview.md` first.

Decision 4 (demand source v1 is GitHub-only, with a search-query primitive
alongside the direct-issue-reference primitive task 003 ships) and Decision 6
(Synapse always targets the repo it is invoked in — reject any reference to a
different repo) shape this task. Task 002 shipped the generic `DemandSource`
contract; task 003 ships the first concrete adapter against it
(`github-issue.ts`, direct-issue-reference); this task ships the second, the
search-query adapter, in its own file.

This task does **not** make `github-query.ts` implement the full
`DemandSource` interface from task 002 (`resolveOne` + `resolveMany`).
Forcing this file to also export a fake/throwing `resolveOne` just to
satisfy `DemandSource`'s shape would violate the repo's own
interface-segregation rule (ISP) — this file has no business resolving a
single direct issue reference, that is task 003's job. Instead this task
exports exactly one plain async function. Task 006 (`intake-skill`, not yet
written) composes this function together with task 003's `resolveOne` into a
`DemandSource`-shaped object literal at the call site; this task does not do
that composition itself.

## Interfaces

`plugins/synapse/scripts/lib/github-query.ts` exports:

```ts
export async function resolveMany(query: string, gh: GhRunner = defaultGhRunner): Promise<DemandItem[]>
```

`GhResult`, `GhRunner`, and `defaultGhRunner` follow the exact same
spawn-based pattern already used in `plugins/lgtm/scripts/submit-review.ts`
and copied into task 003's `plugins/synapse/scripts/lib/github-issue.ts`:

```ts
export interface GhResult { code: number; stdout: string; stderr: string }
export type GhRunner = (args: string[], stdin: string) => Promise<GhResult>;

export const defaultGhRunner: GhRunner = (args, stdin) =>
  new Promise((resolve) => {
    const child = spawn('gh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', (err) => resolve({ code: 1, stdout, stderr: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.end(stdin);
  });
```

This task defines its **own local copy** of this triad inside
`github-query.ts` rather than importing it from task 003's
`github-issue.ts`. Per the overview's task dependency table, tasks 003 and
004 are independent files — neither is in the other's `requires` (both
`requires: [2]` only). Duplicating this ~15-line triad across the two files
is the correct outcome of that independence, not a DRY violation a reviewer
should flag: importing it from `github-issue.ts` would create an undeclared
coupling between two tasks the dependency table says can run in parallel,
and pulling it into a third shared file is exactly the kind of speculative
shared abstraction YAGNI says not to build for two call sites that
otherwise have no reason to know about each other. `resolveMany`'s two
`gh()` calls are read-only and never need a request body, but `GhRunner`'s
signature always takes a `stdin` argument — pass `''` for both calls here
too, matching the type exactly rather than inventing a narrower signature.

**Coverage note (load-bearing, do not skip):** same reasoning as task 003 —
the repo-root `test` script coverage-gates every file under
`plugins/*/scripts/lib/**` at 95% lines/functions, `github-query.ts` lives
under `scripts/lib/` per this task's frontmatter so it is not exempt, and
`defaultGhRunner`'s spawn wiring is legitimately untestable without
spawning the real `gh` binary (do not add a test for it — it would be
flaky and network-dependent). Wrap it in the same `node:coverage`
exclusion comments task 003 used:

```ts
/* node:coverage disable */
export const defaultGhRunner: GhRunner = (args, stdin) => /* ... as above ... */;
/* node:coverage enable */
```

**Behavior.**

- `query` is a raw GitHub search-qualifier string (e.g. `"is:open
  label:bug"`) — the GitHub equivalent of the JQL query the overview
  describes. It is passed through to `gh issue list --search "<query>"
  --json number,title,body,comments,url` **unmodified**. There is no
  special-casing for `label:` — a label filter is already valid
  search-qualifier syntax, and the overview explicitly rejected treating
  "label" as a separate third primitive.
- Guard (this task's own instance of Decision 6, independent of task 003's
  identical-in-spirit guard on `ref`): first call
  `gh(['repo', 'view', '--json', 'nameWithOwner'], '')` (the same call task
  003 makes) to learn the current repo. If `query` contains a `repo:`
  qualifier — extract it with `/\brepo:(\S+)/i`, do not strip it from the
  string sent to `gh`, since the query is forwarded unmodified per above —
  and the extracted repo does not equal the current `nameWithOwner`, throw
  an `Error` naming **both** repos.
- Map each result item to a `DemandItem` the same way task 003 maps a
  single issue: `ref` = `` `${nameWithOwner}#${item.number}` ``,
  `title`/`body`/`url` copied verbatim, `comments` = the result's
  `comments[].body` projected into a plain `string[]`.
- Validate each mapped candidate with `isDemandItem` from
  `./demand-source.ts` (task 002, same `scripts/lib/` directory as this
  file). This is intentionally **different** from task 003's
  throw-on-invalid: task 003 resolves a single item, so an invalid shape
  means there is nothing left to return and throwing is correct. This task
  resolves a batch — one malformed item should not corrupt the whole
  batch. On validation failure, `console.error` a message naming the
  candidate's `ref` and skip that item, continuing with the rest.
- An empty result set (`gh issue list` returns `[]`) returns `[]`, not an
  error.

## Steps

- [ ] **Step 1: Write failing test**

  Create `plugins/synapse/tests/github-query.test.ts` with exactly this
  content:

  ```ts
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
  ```

- [ ] **Step 2: Run the test and confirm it fails**

  From the repo root (`/home/leonardo/projects/skills`):

  ```bash
  node --test plugins/synapse/tests/github-query.test.ts
  ```

  Expected (real output, verified while drafting this task):

  ```
  node:internal/modules/esm/resolve:272
    throw new ERR_MODULE_NOT_FOUND(
          ^

  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/synapse/scripts/lib/github-query.ts' imported from '.../plugins/synapse/tests/github-query.test.ts'
  ...
  ✖ plugins/synapse/tests/github-query.test.ts (57.403ms)
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

  The whole file fails to load as a single failing test, since
  `github-query.ts` does not exist yet (exact parallel of task 003's Step 2).

- [ ] **Step 3: Create `plugins/synapse/scripts/lib/github-query.ts`**

  Write exactly this content:

  ```ts
  import { spawn } from 'node:child_process';
  import { isDemandItem } from './demand-source.ts';
  import type { DemandItem } from './types.ts';

  export interface GhResult { code: number; stdout: string; stderr: string }
  export type GhRunner = (args: string[], stdin: string) => Promise<GhResult>;

  /* node:coverage disable */
  export const defaultGhRunner: GhRunner = (args, stdin) =>
    new Promise((resolve) => {
      const child = spawn('gh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => { stdout += String(chunk); });
      child.stderr.on('data', (chunk) => { stderr += String(chunk); });
      child.on('error', (err) => resolve({ code: 1, stdout, stderr: String(err) }));
      child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
      child.stdin.end(stdin);
    });
  /* node:coverage enable */

  const REPO_QUALIFIER_RE = /\brepo:(\S+)/i;

  interface GhIssueListItem {
    number: number;
    title: string;
    body: string;
    url: string;
    comments: Array<{ body: string }>;
  }

  export async function resolveMany(query: string, gh: GhRunner = defaultGhRunner): Promise<DemandItem[]> {
    const repoRes = await gh(['repo', 'view', '--json', 'nameWithOwner'], '');
    if (repoRes.code !== 0) {
      throw new Error(`github-query: gh repo view failed (exit ${repoRes.code}): ${repoRes.stderr.trim()}`);
    }
    const { nameWithOwner } = JSON.parse(repoRes.stdout) as { nameWithOwner: string };

    const qualifierMatch = REPO_QUALIFIER_RE.exec(query);
    if (qualifierMatch) {
      const queriedRepo = qualifierMatch[1];
      if (queriedRepo !== nameWithOwner) {
        throw new Error(
          `github-query: query "${query}" targets ${queriedRepo}, but Synapse was invoked in ${nameWithOwner}; cross-repo resolution not supported`,
        );
      }
    }

    const listRes = await gh(
      ['issue', 'list', '--search', query, '--json', 'number,title,body,comments,url'],
      '',
    );
    if (listRes.code !== 0) {
      throw new Error(`github-query: gh issue list failed (exit ${listRes.code}): ${listRes.stderr.trim()}`);
    }
    const items = JSON.parse(listRes.stdout) as GhIssueListItem[];

    const results: DemandItem[] = [];
    for (const item of items) {
      const candidate = {
        ref: `${nameWithOwner}#${item.number}`,
        title: item.title,
        body: item.body,
        comments: (item.comments ?? []).map((comment) => comment.body),
        url: item.url,
      };
      if (isDemandItem(candidate)) {
        results.push(candidate);
      } else {
        console.error(`github-query: skipping malformed result ${candidate.ref} (does not satisfy DemandItem)`);
      }
    }
    return results;
  }
  ```

  `./demand-source.ts` and `./types.ts` are task 002's files, already in
  `plugins/synapse/scripts/lib/` from task 002.

- [ ] **Step 4: Run the test again and confirm it passes**

  ```bash
  node --test plugins/synapse/tests/github-query.test.ts
  ```

  Expected (real output, actually verified, not projected):

  ```
  ✔ resolveMany resolves a query with no repo: qualifier against the current repo (1.160542ms)
  ✔ resolveMany succeeds when the query repo: qualifier matches the current repo (0.212944ms)
  ✔ resolveMany throws when the query repo: qualifier targets a different repo (0.266165ms)
  ✔ resolveMany logs and skips a malformed item instead of throwing (0.176114ms)
  ✔ resolveMany returns an empty array when gh issue list has no results (0.685663ms)
  ✔ resolveMany throws when gh repo view fails (0.111292ms)
  ✔ resolveMany throws when gh issue list fails (0.217825ms)
  ℹ tests 7
  ℹ suites 0
  ℹ pass 7
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```

- [ ] **Step 5: Run coverage-scoped verification**

  ```bash
  node --test --experimental-test-coverage \
    --test-coverage-include='plugins/synapse/scripts/lib/github-query.ts' \
    --test-coverage-lines=95 --test-coverage-functions=95 \
    plugins/synapse/tests/github-query.test.ts
  ```

  Expected (real output, exit code `0`):

  ```
  ℹ tests 7
  ℹ pass 7
  ℹ fail 0
  ℹ start of coverage report
  ℹ --------------------------------------------------------------------
  ℹ file             | line % | branch % | funcs % | uncovered lines
  ℹ --------------------------------------------------------------------
  ℹ github-query.ts  | 100.00 |    93.33 |  100.00 |
  ℹ --------------------------------------------------------------------
  ℹ all files        | 100.00 |    93.33 |  100.00 |
  ℹ --------------------------------------------------------------------
  ℹ end of coverage report
  ```

  Branch coverage sits at 93.33% (the `item.comments ?? []` fallback for a
  malformed item missing `comments` entirely is never exercised by these
  tests), but the gate this task must satisfy — both in this scoped command
  and in the repo-root `npm run test` script — only thresholds `--lines` and
  `--functions`, not `--branches`; both are 100.00%, so the command exits
  `0`. This command scopes `--test-coverage-include` to only this task's own
  file, not `plugins/synapse/scripts/lib/**` — task 002's `demand-source.ts`
  and task 003's `github-issue.ts` are each verified independently by their
  own scoped commands, and this task must not depend on either of their test
  files existing to pass its own gate.

- [ ] **Step 6: Hand off files for staging**

  This task's executor does not run git commands. Once Steps 1–5 are
  complete and Step 5's scoped `node --test` run passes with lines and
  functions coverage both ≥ 95% for
  `plugins/synapse/scripts/lib/github-query.ts`, the orchestrator stages
  exactly the files listed in this task's frontmatter:

  - `plugins/synapse/scripts/lib/github-query.ts`
  - `plugins/synapse/tests/github-query.test.ts`
