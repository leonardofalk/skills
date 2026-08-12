---
task: 3
slug: github-issue-adapter
requires: [2]
status: done
model: sonnet
effort: medium
skills: []
files:
  - plugins/synapse/scripts/lib/github-issue.ts
  - plugins/synapse/tests/github-issue.test.ts
---

# Task Three — GitHub issue adapter

Read `000-overview.md` first.

Decision 4 (demand source v1 is GitHub-only, with a direct-issue-reference
primitive) and Decision 6 (Synapse always targets the repo it is invoked in
— reject any reference to a different repo) shape this task. Decision 5
shipped the generic contract in task 002; this task ships the first of the
two concrete adapters against it (task 004 ships the second, the
search-query adapter, in a separate file).

This task does **not** make `github-issue.ts` implement the full
`DemandSource` interface from task 002 (`resolveOne` + `resolveMany`).
Forcing this file to also export a fake/throwing `resolveMany` just to
satisfy `DemandSource`'s shape would violate the repo's own
interface-segregation rule (ISP) — this file has no business implementing
query search. Instead this task exports exactly one plain async function.
Task 006 (`intake-skill`, not yet written) composes this function together
with task 004's `resolveMany` into a `DemandSource`-shaped object literal at
the call site; this task does not need to do that composition itself.

## Interfaces

`plugins/synapse/scripts/lib/github-issue.ts` exports:

```ts
export async function resolveOne(ref: string, gh: GhRunner = defaultGhRunner): Promise<DemandItem>
```

`GhResult`, `GhRunner`, and `defaultGhRunner` follow the exact pattern
already used in `plugins/lgtm/scripts/submit-review.ts` — a plain function
type (not the class-based `GhRunner` interface with a sync `.run()` method
used by `plugins/lgtm/scripts/lib/gh.ts` / `plugins/lgtm/tests/fetch-pr.test.ts`;
this task deliberately does not use that one):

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

`resolveOne`'s two `gh()` calls are read-only (`gh repo view`, `gh issue
view`) and never need a request body, but `GhRunner`'s signature always
takes a `stdin` argument — pass `''` for both, matching the type exactly
rather than inventing a narrower signature.

**Coverage note (load-bearing, do not skip):** the repo-root `test` script
coverage-gates every file under `plugins/*/scripts/lib/**` at 95%
lines/functions. `submit-review.ts` is exempt because it lives directly
under `plugins/lgtm/scripts/`, outside `scripts/lib/**`. `github-issue.ts`
lives under `scripts/lib/` per this task's frontmatter, so it is not exempt,
and `defaultGhRunner`'s spawn wiring is legitimately untestable without
spawning a real `gh` binary (do not add such a test — it would be flaky and
network-dependent). Wrap `defaultGhRunner` in Node's built-in
coverage-exclusion comments so the gate measures only what this task's tests
can exercise deterministically:

```ts
/* node:coverage disable */
export const defaultGhRunner: GhRunner = (args, stdin) => /* ... as above ... */;
/* node:coverage enable */
```

Verified empirically while drafting this task (see Step 5): without these
two comments the scoped coverage run fails at 89.77% lines / 75.00%
functions with `defaultGhRunner`'s body reported as uncovered; with them it
reports 100.00% lines / branches / functions.

**`ref` accepts three forms**, resolved in this order:

1. Bare issue number — `"123"` (matches `/^\d+$/`).
2. `"owner/repo#123"` (matches `/^([^/\s#]+)\/([^/\s#]+)#(\d+)$/`).
3. A full URL — `"https://github.com/owner/repo/issues/123"` (matches
   `/^https:\/\/github\.com\/([^/\s#]+)\/([^/\s#]+)\/issues\/(\d+)\/?$/`).

**Resolution logic:**

1. Determine the current repo via `gh(['repo', 'view', '--json', 'nameWithOwner'], '')`
   using the injected `gh` runner. Parse the JSON stdout as
   `{ nameWithOwner: string }` and split it on `/` into
   `currentOwner`/`currentRepo`. If `code !== 0`, throw an `Error` including
   `repoRes.stderr.trim()`.
2. Parse `ref` into `{ owner, repo, number }` using the three forms above
   (bare number → `owner`/`repo` default to `currentOwner`/`currentRepo`).
   If `ref` matches none of the three forms, throw an `Error` naming the
   unparseable `ref` and listing the three accepted forms.
3. If the parsed `owner/repo` does not equal `nameWithOwner` from step 1,
   throw an `Error` whose message names **both** repos (the ref's target and
   `nameWithOwner`) — per Decision 6, Synapse never resolves an issue
   outside the repo it's invoked in.
4. Fetch the issue via
   `gh(['issue', 'view', String(number), '--repo', nameWithOwner, '--json', 'title,body,comments,url'], '')`.
   If `code !== 0`, throw an `Error` including `issueRes.stderr.trim()`.
5. Map the parsed JSON to a `DemandItem`: `ref` = `` `${nameWithOwner}#${number}` ``;
   `title`, `body`, `url` copied verbatim; `comments` = the JSON `comments`
   array's `body` field on each entry, projected into a plain `string[]`
   (dropping `author`, `createdAt`, and every other field gh's comment
   objects carry — `DemandItem.comments` is `string[]` per task 002's
   contract, not comment objects).
6. Validate the built candidate with `isDemandItem` from `./demand-source.ts`
   (task 002, same `scripts/lib/` directory — **not** `../lib/demand-source.ts`,
   which does not resolve from this file's own location) before returning
   it. If validation fails, throw an `Error` naming the candidate's `ref` —
   this means `gh`'s JSON shape changed underneath us and the mismatch must
   not propagate silently downstream.

## Steps

- [ ] **Step 1: Write the failing test**

  Create `plugins/synapse/tests/github-issue.test.ts` with exactly this
  content:

  ```ts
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
  ```

  Every assertion checks the full JSON object (`assert.deepEqual` against
  `EXPECTED_ITEM` or the full recorded `calls` array), not a fragment —
  matching the style of `plugins/lgtm/tests/fetch-pr.test.ts`'s
  `assert.deepEqual(result.files.map(...), [...])` checks.

- [ ] **Step 2: Run the test and confirm it fails**

  From the repo root (`/home/leonardo/projects/skills`), with
  `plugins/synapse/scripts/lib/github-issue.ts` not yet created:

  ```bash
  node --test plugins/synapse/tests/github-issue.test.ts
  ```

  Verified (this exact command was run against a temporary copy of these
  files while drafting this task; real output, not a projection):

  ```
  node:internal/modules/esm/resolve:272
      throw new ERR_MODULE_NOT_FOUND(
            ^

  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/synapse/scripts/lib/github-issue.ts' imported from '.../plugins/synapse/tests/github-issue.test.ts'
  ...
  ✖ plugins/synapse/tests/github-issue.test.ts (47.037577ms)
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

  The whole file fails to load as a single failing test, since
  `github-issue.ts` does not exist yet (exact parallel to task 002's Step 2).

- [ ] **Step 3: Create `plugins/synapse/scripts/lib/github-issue.ts`**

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

  interface ParsedRef { owner: string; repo: string; number: number }

  const BARE_NUMBER_RE = /^\d+$/;
  const OWNER_REPO_HASH_RE = /^([^/\s#]+)\/([^/\s#]+)#(\d+)$/;
  const ISSUE_URL_RE = /^https:\/\/github\.com\/([^/\s#]+)\/([^/\s#]+)\/issues\/(\d+)\/?$/;

  function parseRef(ref: string, currentOwner: string, currentRepo: string): ParsedRef {
    const trimmed = ref.trim();
    if (BARE_NUMBER_RE.test(trimmed)) {
      return { owner: currentOwner, repo: currentRepo, number: Number(trimmed) };
    }
    const urlMatch = ISSUE_URL_RE.exec(trimmed);
    if (urlMatch) {
      return { owner: urlMatch[1], repo: urlMatch[2], number: Number(urlMatch[3]) };
    }
    const shortMatch = OWNER_REPO_HASH_RE.exec(trimmed);
    if (shortMatch) {
      return { owner: shortMatch[1], repo: shortMatch[2], number: Number(shortMatch[3]) };
    }
    throw new Error(
      `github-issue: could not parse ref "${ref}" (expected a bare issue number, "owner/repo#N", or a github.com issue URL)`,
    );
  }

  interface GhIssueViewJson {
    title: string;
    body: string;
    url: string;
    comments: Array<{ body: string }>;
  }

  export async function resolveOne(ref: string, gh: GhRunner = defaultGhRunner): Promise<DemandItem> {
    const repoRes = await gh(['repo', 'view', '--json', 'nameWithOwner'], '');
    if (repoRes.code !== 0) {
      throw new Error(`github-issue: gh repo view failed (exit ${repoRes.code}): ${repoRes.stderr.trim()}`);
    }
    const { nameWithOwner } = JSON.parse(repoRes.stdout) as { nameWithOwner: string };
    const [currentOwner, currentRepo] = nameWithOwner.split('/');

    const parsed = parseRef(ref, currentOwner, currentRepo);
    const parsedFullName = `${parsed.owner}/${parsed.repo}`;
    if (parsedFullName !== nameWithOwner) {
      throw new Error(
        `github-issue: ref "${ref}" targets ${parsedFullName}, but Synapse was invoked in ${nameWithOwner}; cross-repo resolution is not supported`,
      );
    }

    const issueRes = await gh(
      ['issue', 'view', String(parsed.number), '--repo', nameWithOwner, '--json', 'title,body,comments,url'],
      '',
    );
    if (issueRes.code !== 0) {
      throw new Error(`github-issue: gh issue view failed (exit ${issueRes.code}): ${issueRes.stderr.trim()}`);
    }
    const issue = JSON.parse(issueRes.stdout) as GhIssueViewJson;

    const candidate = {
      ref: `${nameWithOwner}#${parsed.number}`,
      title: issue.title,
      body: issue.body,
      comments: issue.comments.map((comment) => comment.body),
      url: issue.url,
    };

    if (!isDemandItem(candidate)) {
      throw new Error(`github-issue: gh issue view returned a shape that does not satisfy DemandItem for ${candidate.ref}`);
    }
    return candidate;
  }
  ```

  Imports `isDemandItem` from `./demand-source.ts` and the `DemandItem` type
  from `./types.ts` — both created by task 002 in the same
  `plugins/synapse/scripts/lib/` directory, already staged by the time this
  task runs (task 002 is a `requires` dependency of this task).

- [ ] **Step 4: Run the test and confirm it passes**

  ```bash
  node --test plugins/synapse/tests/github-issue.test.ts
  ```

  Verified (real output):

  ```
  ✔ resolveOne resolves a bare issue number against the current repo (1.161432ms)
  ✔ resolveOne resolves an "owner/repo#N" ref matching the current repo (0.196814ms)
  ✔ resolveOne resolves a full github.com issue URL matching the current repo (0.169613ms)
  ✔ resolveOne throws naming both repos when the ref targets a different repo (0.296866ms)
  ✔ resolveOne throws on a ref matching none of the three accepted forms (0.091052ms)
  ✔ resolveOne throws when gh repo view fails (0.640393ms)
  ✔ resolveOne throws when gh issue view fails (0.169733ms)
  ✔ resolveOne throws when gh issue view returns a shape that fails isDemandItem (0.177513ms)
  ℹ tests 8
  ℹ suites 0
  ℹ pass 8
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```

- [ ] **Step 5: Run the coverage-scoped verification**

  ```bash
  node --test --experimental-test-coverage \
    --test-coverage-include='plugins/synapse/scripts/lib/github-issue.ts' \
    --test-coverage-lines=95 --test-coverage-functions=95 \
    plugins/synapse/tests/github-issue.test.ts
  ```

  Verified (real output, exit code `0`):

  ```
  ℹ tests 8
  ℹ pass 8
  ℹ fail 0
  ℹ start of coverage report
  ℹ --------------------------------------------------------------------
  ℹ file                | line % | branch % | funcs % | uncovered lines
  ℹ --------------------------------------------------------------------
  ℹ ... github-issue.ts | 100.00 |   100.00 |  100.00 |
  ℹ --------------------------------------------------------------------
  ℹ all files           | 100.00 |   100.00 |  100.00 |
  ℹ --------------------------------------------------------------------
  ℹ end of coverage report
  ```

  This scopes `--test-coverage-include` to only this task's own file, not
  `plugins/synapse/scripts/lib/**` — task 002's `demand-source.ts` is
  verified independently by task 002's own scoped command, and this task
  must not depend on task 002's test file existing to pass its own gate.
  Confirmed without the two `node:coverage` comments from Step 3, this same
  command instead reports `89.77% line coverage` / `75.00% function
  coverage` and exits non-zero.

- [ ] **Step 6: Hand off files for staging**

  This task's executor does not run git commands. Once Steps 1-5 are
  complete and Step 5's scoped `node --test` run passes with lines and
  functions coverage ≥ 95% for `plugins/synapse/scripts/lib/github-issue.ts`,
  the orchestrator stages exactly the files listed in this task's
  frontmatter:

  - `plugins/synapse/scripts/lib/github-issue.ts`
  - `plugins/synapse/tests/github-issue.test.ts`
