---
task: 5
slug: branch-protection-preflight
requires: [1]
status: done
model: sonnet
effort: medium
skills: []
files:
  - plugins/synapse/scripts/preflight.ts
  - plugins/synapse/tests/preflight.test.ts
---

# Task Five — Branch-protection preflight

Read `000-overview.md` first.

Decision 12 (a single GitHub identity pushes code and self-reviews it —
no separate reviewer bot) means Synapse's only real backstop against a
bad autonomous merge is required-approval branch protection actually
being turned on for the target repo. Decision 14 makes that backstop a
hard precondition: before Synapse runs autonomously it must verify the
current repo's default branch requires at least one approving review
before merge, and refuse loudly — with a concrete remediation message,
not a stack trace — if it does not. This task implements that check as
a small, self-contained preflight gate. Task 006 (`intake-skill`, not
yet written) is the caller that will run this gate first and abort the
whole flow if it fails; this task does not need to know anything about
that caller.

## Interfaces

**File-list correction (read this before writing anything):** the
overview's task table lists a shared `plugins/synapse/scripts/lib/gh.ts`
against this task. That line is stale. Tasks 003 and 004 each defined
their own local, spawn-based `GhResult` / `GhRunner` / `defaultGhRunner`
triad instead of importing a shared class-based `gh.ts` — they
deliberately avoided `plugins/lgtm/scripts/lib/gh.ts`'s sync/class
pattern. This task follows the same Synapse-internal convention:
`preflight.ts` defines its own local copy of the identical spawn-based
triad, inline in the same file. Do **not** create `plugins/synapse/scripts/lib/gh.ts`.
Do **not** import anything from tasks 003 or 004's files — those live in
an unrelated part of the file tree despite what the overview's
dependency table implies, and this task's own frontmatter already
states the true dependency: `requires: [1]` only (the plugin scaffold),
nothing from 003 or 004.

`plugins/synapse/scripts/preflight.ts` exports:

```ts
export interface GhResult {
  code: number;
  stdout: string;
  stderr: string;
}
export type GhRunner = (args: string[], stdin: string) => Promise<GhResult>;
export const defaultGhRunner: GhRunner;

export interface PreflightResult {
  ok: boolean;
  message?: string;
}

export async function runPreflightChecks(gh: GhRunner = defaultGhRunner): Promise<PreflightResult>
export async function main(gh: GhRunner = defaultGhRunner): Promise<number>
```

`PreflightResult` and the `main()` / exit-code convention mirror
`plugins/lgtm/scripts/preflight.ts` exactly — read that file directly,
it is the behavioral precedent for "refuse loudly with a remediation
message instead of throwing." The one deliberate difference: lgtm's
`GhRunner` is a class-based, synchronous `.run()` method (from
`plugins/lgtm/scripts/lib/gh.ts`), so lgtm's `main()` is synchronous.
This task's `GhRunner` is the async, spawn-based function type from
tasks 003/004, so `runPreflightChecks` and `main` are both `async` and
return `Promise`s. `main()` writes exactly `'synapse: branch protection OK\n'`
to stdout and returns `0` on success; on failure it writes
`` `${result.message}\n` `` to stderr and returns `1` — same shape as
lgtm's `main()`, just awaited.

`defaultGhRunner` is the same spawn-based implementation used in tasks
003/004:

```ts
import { spawn } from 'node:child_process';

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
```

**Coverage note:** the repo-root `test` script only coverage-gates
files under `plugins/*/scripts/lib/**` at 95% lines/functions.
`preflight.ts` lives directly under `plugins/synapse/scripts/`, outside
`scripts/lib/**` — same location as `plugins/lgtm/scripts/preflight.ts`
and `plugins/lgtm/scripts/submit-review.ts` — so it is exempt from that
gate. Wrap `defaultGhRunner` in the `/* node:coverage disable */` /
`/* node:coverage enable */` comments anyway, purely for consistency
with tasks 003/004; no coverage-scoped verification step is required
for this task.

## Behavior

`runPreflightChecks` implements Decision 14:

1. Call `gh(['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef'], '')`
   to get the current repo's `nameWithOwner` and its default branch's
   name (`defaultBranchRef.name`).
2. Call `gh(['api', 'repos/{nameWithOwner}/branches/{branch}/protection'], '')`,
   where `{branch}` is the default branch name from step 1.
3. If that call fails and `stderr` contains `'404'` (branch protection
   is not configured at all), return `{ ok: false, message }` where
   `message` names the repo and branch and tells the user to configure
   required-approval branch protection before running Synapse
   autonomously.
4. If the call succeeds, parse the JSON response and read
   `required_pull_request_reviews.required_approving_review_count`. If
   that field is missing, `null`, or `0` (protection exists but does
   not require pull-request reviews, or requires zero), return the same
   `{ ok: false, message }` shape and remediation guidance as step 3.
5. If `required_approving_review_count >= 1`, return `{ ok: true }`.
6. Any other `gh` failure — `gh repo view` itself failing (network,
   auth, not a git repo, etc.), or the protection call failing with a
   non-404 error — returns `{ ok: false, message }` quoting the real
   `stderr.trim()` from the failing call, not a generic message.

## Steps

- [ ] **Step 1: Write failing test**

  Create `plugins/synapse/tests/preflight.test.ts`:

  ```ts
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
  ```

- [ ] **Step 2: Run failing test, confirm it fails because `preflight.ts` does not exist**

  From the repo root (`/home/leonardo/projects/skills`):

  ```bash
  node --test plugins/synapse/tests/preflight.test.ts
  ```

  Verified (real output, drafting this task against an equivalent
  standalone harness at the same relative depth before `preflight.ts`
  existed):

  ```
  node:internal/modules/esm/resolve:272
    throw new ERR_MODULE_NOT_FOUND(
          ^

  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/synapse/scripts/preflight.ts' imported from '.../plugins/synapse/tests/preflight.test.ts'
  ...
  Node.js v26.5.0
  ```

  The whole file fails to load with a single failing test, since
  `preflight.ts` does not exist yet.

- [ ] **Step 3: Create `plugins/synapse/scripts/preflight.ts`**

  Write exactly this content:

  ```ts
  import { spawn } from 'node:child_process';

  export interface GhResult {
    code: number;
    stdout: string;
    stderr: string;
  }

  export type GhRunner = (args: string[], stdin: string) => Promise<GhResult>;

  /* node:coverage disable */
  export const defaultGhRunner: GhRunner = (args, stdin) =>
    new Promise((resolve) => {
      const child = spawn('gh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => {
        stdout += String(chunk);
      });
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk);
      });
      child.on('error', (err) => resolve({ code: 1, stdout, stderr: String(err) }));
      child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
      child.stdin.end(stdin);
    });
  /* node:coverage enable */

  export interface PreflightResult {
    ok: boolean;
    message?: string;
  }

  interface RepoViewJson {
    nameWithOwner: string;
    defaultBranchRef: { name: string };
  }

  interface BranchProtectionJson {
    required_pull_request_reviews?: {
      required_approving_review_count?: number | null;
    } | null;
  }

  function remediation(nameWithOwner: string, branch: string): string {
    return (
      `synapse: repo ${nameWithOwner} branch "${branch}" does not require at least one approving ` +
      `review before merge. Configure required-approval branch protection on "${branch}" before ` +
      `running Synapse autonomously.`
    );
  }

  /** Runs the Decision-14 gate: refuses loudly unless the current repo's default branch has required-approval branch protection configured. */
  export async function runPreflightChecks(gh: GhRunner = defaultGhRunner): Promise<PreflightResult> {
    const repoRes = await gh(['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef'], '');
    if (repoRes.code !== 0) {
      return { ok: false, message: `synapse: gh repo view failed (exit ${repoRes.code}): ${repoRes.stderr.trim()}` };
    }
    const { nameWithOwner, defaultBranchRef } = JSON.parse(repoRes.stdout) as RepoViewJson;
    const branch = defaultBranchRef.name;

    const protectionRes = await gh(['api', `repos/${nameWithOwner}/branches/${branch}/protection`], '');
    if (protectionRes.code !== 0) {
      if (protectionRes.stderr.includes('404')) {
        return { ok: false, message: remediation(nameWithOwner, branch) };
      }
      return {
        ok: false,
        message: `synapse: gh api branch protection check failed (exit ${protectionRes.code}): ${protectionRes.stderr.trim()}`,
      };
    }

    const protection = JSON.parse(protectionRes.stdout) as BranchProtectionJson;
    const count = protection.required_pull_request_reviews?.required_approving_review_count;
    if (count === undefined || count === null || count < 1) {
      return { ok: false, message: remediation(nameWithOwner, branch) };
    }

    return { ok: true };
  }

  export async function main(gh: GhRunner = defaultGhRunner): Promise<number> {
    const result = await runPreflightChecks(gh);
    if (result.ok) {
      process.stdout.write('synapse: branch protection OK\n');
      return 0;
    }
    process.stderr.write(`${result.message}\n`);
    return 1;
  }

  if (import.meta.main) process.exit(await main());
  ```

- [ ] **Step 4: Run test again, confirm all pass**

  ```bash
  node --test plugins/synapse/tests/preflight.test.ts
  ```

  Verified (real output, exit code `0`):

  ```
  ✔ runPreflightChecks returns ok when default branch requires >= 1 approving review (0.896127ms)
  ✔ runPreflightChecks refuses when branch has no protection configured (404) (0.209364ms)
  ✔ runPreflightChecks refuses when protection exists but omits required_approving_review_count (0.073401ms)
  ✔ runPreflightChecks refuses when required_approving_review_count is 0 (0.062562ms)
  ✔ runPreflightChecks fails loudly on a non-404 gh api error, quoting real stderr (0.179443ms)
  ✔ runPreflightChecks fails loudly when gh repo view itself fails (0.893884ms)
  ✔ main writes success message to stdout and returns 0 (0.195394ms)
  ✔ main writes remediation message to stderr and returns 1 (0.227804ms)
  ℹ tests 8
  ℹ suites 0
  ℹ pass 8
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```

  As noted under Coverage above, `preflight.ts` lives outside
  `scripts/lib/**` so the repo-root `test` script's 95% gate does not
  apply to it and no separate coverage-scoped command is required for
  this task.

- [ ] **Step 5: Mark task done**

  Update this file's frontmatter from `status: pending` to
  `status: done` once Steps 1–4 all pass exactly as shown above.
