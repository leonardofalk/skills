---
task: 6
slug: intake-skill
requires: [3, 4, 5]
status: done
model: sonnet
effort: medium
skills: []
files:
  - plugins/synapse/scripts/intake.ts
  - plugins/synapse/tests/intake.test.ts
  - plugins/synapse/skills/intake/SKILL.md
---

# Task Six — Intake skill

Read `000-overview.md` first — Decision 14 (refuse loudly, before doing
anything else, if the target repo lacks required-approval branch
protection) and Decision 16 (`synapse:intake` is one of four Synapse
skills, feeding `synapse:brainstorm`) shape this task. This task gates
Synapse's whole run on task 005's preflight check, then resolves the
demand source into one or more `DemandItem`s by composing task 003's
`resolveOne` and task 004's `resolveMany` — the exact composition point
both of those tasks explicitly deferred to here.

**File-list correction (read this before writing anything):** the
overview's task dependency table lists only `skills/intake/SKILL.md`
against task 006. That line is incomplete. This repo's own rule in
`.ai/rules/code-style.md` states "every skill must prioritize
deterministic scripts/ calls referenced by the skill itself" — the
ref-vs-query detection and the `resolveOne`/`resolveMany` composition
are exactly that kind of deterministic logic, so they must live in a
script the skill invokes, not be improvised by the agent running the
skill (same reasoning task 001 and task 005 already applied to their
own file lists). This task's frontmatter above is therefore corrected to
three files — `scripts/intake.ts`, `tests/intake.test.ts`, and
`skills/intake/SKILL.md` — not the one the overview's table shows.

## Interfaces

`plugins/synapse/scripts/intake.ts` exports:

```ts
export interface IntakeResult {
  items: DemandItem[];
}
export async function runIntake(input: string, gh?: GhRunner): Promise<IntakeResult>
export async function main(argv: string[], gh: GhRunner = defaultGhRunner): Promise<number>
```

`DemandItem` comes from task 002's `./lib/types.ts`. `GhResult`,
`GhRunner`, and `defaultGhRunner` are **not** redefined a third time in
this file — this task imports them from task 003's
`./lib/github-issue.ts` (`import { resolveOne, defaultGhRunner, type
GhRunner } from './lib/github-issue.ts';`), alongside task 004's
`resolveMany` from `./lib/github-query.ts`. Unlike tasks 003/004 (which
deliberately keep separate local copies of the spawn triad because
neither is in the other's `requires`), this task's frontmatter already
`requires: [3, 4, 5]` — it imports directly from both files regardless,
so reusing task 003's `defaultGhRunner` here adds no coupling beyond
what this task already has. Writing a third identical ~15-line spawn
implementation would be pure duplication with no independence to
preserve. `github-issue.ts`'s `GhRunner`/`GhResult` and
`preflight.ts`'s own local copies (task 005) are structurally identical
types (`(args: string[], stdin: string) => Promise<GhResult>` over
`{ code: number; stdout: string; stderr: string }`), so passing the same
value to `runPreflightChecks`, `resolveOne`, and `resolveMany` type-checks
without any adapter.

Import paths are relative to `intake.ts`'s own location
(`plugins/synapse/scripts/intake.ts`), **not** to the test file's
location — `./preflight.ts` (task 005, same `scripts/` directory) and
`./lib/github-issue.ts` / `./lib/github-query.ts` / `./lib/types.ts`
(same `scripts/lib/` subdirectory). Only `tests/intake.test.ts` (a
sibling of `scripts/`, not inside it) uses the `../scripts/...` prefix.

**`runIntake` behavior:**

1. Run `runPreflightChecks(gh)` (Decision 14, task 005). If
   `!result.ok`, `throw new Error(result.message)` — refuse loudly
   before resolving anything. Threading the same `gh` value into
   `runPreflightChecks` is the entire swap mechanism: there is no
   separate injection point for it, and none is needed — a caller that
   passes a fake `gh` into `runIntake` transparently makes the preflight
   check fake too, mirroring the `gh` parameter pattern already used in
   tasks 003/004/005.
2. Detect whether `input` is a single issue reference or a search query
   by testing it against the same three shapes task 003's `resolveOne`
   parses: a bare issue number (`/^\d+$/`), `"owner/repo#N"`
   (`/^[\w.-]+\/[\w.-]+#\d+$/`), or a full `github.com` issue URL
   (`/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+\/?$/` — this
   task's own regex; task 003 never stated one literally for the URL
   form). These three are detection-only, not a second parser — they
   intentionally use a tighter `[\w.-]` owner/repo character class than
   task 003's internal `[^/\s#]+`, which is fine because GitHub only
   allows `[\w.-]` characters in real owner/repo names, so both accept
   the same real-world inputs; task 003's `parseRef` remains the single
   source of truth for actually parsing a matched ref. If `input`
   matches any of the three, treat it as a single ref; otherwise treat
   the whole string as a search query.
3. Compose task 003's `resolveOne` and task 004's `resolveMany` into one
   object literal typed `DemandSource` (task 002's `./lib/types.ts`) —
   the composition point both tasks explicitly deferred to this task:
   ```ts
   const demandSource: DemandSource = {
     resolveOne: (ref) => resolveOne(ref, gh),
     resolveMany: (query) => resolveMany(query, gh),
   };
   ```
   Call `demandSource.resolveOne(input)` (step 2 matched a single ref —
   wrap the one `DemandItem` result in a one-element array) or
   `demandSource.resolveMany(input)` (step 2 fell through to the query
   branch), and return `{ items }`.

**`main` behavior.** A thin CLI wrapper: `argv[0]` is the input string.
Empty or missing input is a user-input-boundary failure (this repo's own
rule: validate all input at a system boundary, fail fast with a clear
message) — `main` throws before calling `runIntake` in that case. On
success, prints `JSON.stringify({ items }, null, 2)` plus a trailing
newline to stdout and returns `0`. On a preflight refusal or any other
thrown error, prints the error's `message` plus a trailing newline to
stderr and returns `1` — the same "refuse loudly, no working around it"
posture as `plugins/lgtm/scripts/preflight.ts`'s own `main()`.

**Testability note (deviation, documented):** the task-level signature
sketch above was `main(argv: string[]): Promise<number>` with no second
parameter. This task adds an optional `gh: GhRunner = defaultGhRunner`
parameter to `main`'s actual implementation. This does not change
`main`'s exported call signature — a function with an extra optional
parameter is still assignable to `(argv: string[]) => Promise<number>`,
and `if (import.meta.main) process.exit(await main(process.argv.slice(2)));`
calls it with one argument exactly as the sketch implies. Without this,
`main`'s own preflight-refusal and JSON-output paths could only be
exercised by spawning a real `gh` process — the same flaky,
network-dependent test tasks 003/004/005 explicitly refused to write for
`defaultGhRunner` itself.

**Coverage note.** `intake.ts` lives directly under
`plugins/synapse/scripts/`, not `scripts/lib/**` — same location as
`preflight.ts` (task 005) and `plugins/lgtm/scripts/submit-review.ts` —
so the repo-root `test` script's 95% lines/functions coverage gate
(scoped to `plugins/*/scripts/lib/**`) does not apply to it. No
coverage-scoped verification step is required for this task, matching
task 005's precedent.

## Steps

- [ ] **Step 1: Write the failing test**

  Create `plugins/synapse/tests/intake.test.ts` with exactly this
  content:

  ```ts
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
  ```

- [ ] **Step 2: Run the test and confirm it fails**

  From the repo root (`/home/leonardo/projects/skills`), with
  `plugins/synapse/scripts/intake.ts` not yet created:

  ```bash
  node --test plugins/synapse/tests/intake.test.ts
  ```

  Verified (real output, run against an equivalent standalone harness at
  the same relative depth while drafting this task):

  ```
  node:internal/modules/esm/resolve:272
      throw new ERR_MODULE_NOT_FOUND(
            ^

  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/synapse/scripts/intake.ts' imported from '.../plugins/synapse/tests/intake.test.ts'
  ...
  ✖ plugins/synapse/tests/intake.test.ts (49.044361ms)
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

  The whole file fails to load as a single failing test, since
  `intake.ts` does not exist yet (exact parallel of tasks 003/004/005's
  Step 2).

- [ ] **Step 3: Create `plugins/synapse/scripts/intake.ts`**

  Write exactly this content:

  ```ts
  import { resolveOne, defaultGhRunner, type GhRunner } from './lib/github-issue.ts';
  import { resolveMany } from './lib/github-query.ts';
  import { runPreflightChecks } from './preflight.ts';
  import type { DemandItem, DemandSource } from './lib/types.ts';

  export interface IntakeResult {
    items: DemandItem[];
  }

  const BARE_NUMBER_RE = /^\d+$/;
  const OWNER_REPO_HASH_RE = /^[\w.-]+\/[\w.-]+#\d+$/;
  const ISSUE_URL_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+\/?$/;

  function isSingleIssueRef(input: string): boolean {
    const trimmed = input.trim();
    return BARE_NUMBER_RE.test(trimmed) || OWNER_REPO_HASH_RE.test(trimmed) || ISSUE_URL_RE.test(trimmed);
  }

  /**
   * Gates on Decision 14's branch-protection preflight, then resolves `input`
   * into one or more DemandItems: a single issue reference (bare number,
   * "owner/repo#N", or a github.com issue URL) via resolveOne, or a GitHub
   * search query via resolveMany. Threading the same `gh` runner into
   * runPreflightChecks and both adapters is what makes runPreflightChecks
   * swappable in tests -- there is no separate injection point for it.
   */
  export async function runIntake(input: string, gh?: GhRunner): Promise<IntakeResult> {
    const preflight = await runPreflightChecks(gh);
    if (!preflight.ok) {
      throw new Error(preflight.message);
    }

    const demandSource: DemandSource = {
      resolveOne: (ref) => resolveOne(ref, gh),
      resolveMany: (query) => resolveMany(query, gh),
    };

    if (isSingleIssueRef(input)) {
      const item = await demandSource.resolveOne(input);
      return { items: [item] };
    }
    const items = await demandSource.resolveMany(input);
    return { items };
  }

  export async function main(argv: string[], gh: GhRunner = defaultGhRunner): Promise<number> {
    const input = argv[0];
    try {
      if (typeof input !== 'string' || input.trim() === '') {
        throw new Error('synapse: intake requires an issue reference or search query as the first argument');
      }
      const result = await runIntake(input, gh);
      process.stdout.write(`${JSON.stringify({ items: result.items }, null, 2)}\n`);
      return 0;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`${message}\n`);
      return 1;
    }
  }

  if (import.meta.main) process.exit(await main(process.argv.slice(2)));
  ```

  `./lib/github-issue.ts`, `./lib/github-query.ts`, and `./lib/types.ts`
  are tasks 003/004/002's files, already staged in
  `plugins/synapse/scripts/lib/` by the time this task runs (tasks
  002-004 are `requires` dependencies of this task). `./preflight.ts` is
  task 005's file, already staged in `plugins/synapse/scripts/`.

- [ ] **Step 4: Run the test again and confirm it passes**

  ```bash
  node --test plugins/synapse/tests/intake.test.ts
  ```

  Verified (real output, actually run, not projected):

  ```
  ✔ main returns 1, writes the preflight refusal to stderr, and never calls gh issue view/list (1.669453ms)
  ✔ runIntake routes bare issue number to resolveOne, not resolveMany (0.416108ms)
  ✔ runIntake routes "owner/repo#N" to resolveOne, not resolveMany (0.239074ms)
  ✔ runIntake routes a full github.com issue URL to resolveOne, not resolveMany (0.174013ms)
  ✔ runIntake routes a query-shaped input to resolveMany, not resolveOne (0.362037ms)
  ✔ main prints { items } as pretty JSON to stdout and returns 0 on success (0.234444ms)
  ℹ tests 6
  ℹ suites 0
  ℹ pass 6
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ```

- [ ] **Step 5: Create `plugins/synapse/skills/intake/SKILL.md`**

  No test needed — skills aren't unit-testable. Write exactly this
  content:

  ```markdown
  ---
  name: intake
  description: Use when Synapse needs to resolve a GitHub demand source (a single issue reference or a search query) into one or more DemandItems before seeding newton:brainstorm — gates on the branch-protection preflight first and refuses loudly if it is not configured, otherwise returns the resolved items as JSON.
  model: sonnet
  effort: medium
  allowed-tools: Read, Bash
  metadata:
    author: Leonardo <leonardo.falk@hotmail.com>
    created_at: 2026-08-09
    updated_at: 2026-08-09
  ---

  # Synapse Intake

  Resolve a demand source — a single GitHub issue reference or a search
  query — into one or more `DemandItem`s. One deterministic script call;
  no judgment calls about how to parse or route the input, that logic
  lives entirely in `scripts/intake.ts`.

  ## Process

  1. Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/intake.ts "<input>"`, where
     `<input>` is the issue reference or search query the caller
     supplied, quoted as a single argument.
  2. Exit `0`: the script's stdout is `{ "items": [...] }` — parse it and
     confirm `items.length >= 1`. Zero items from a valid query is not a
     script error, but Synapse has nothing to seed `newton:brainstorm`
     with; stop and report that no matching issues were found rather
     than passing an empty seed downstream.
  3. Exit nonzero: relay stderr verbatim and stop. This is Decision 14's
     branch-protection gate refusing, or a `gh` resolution failure —
     never work around either by retrying, resolving manually, or
     fabricating items.

  ## Hard Gates

  - Never call `gh` yourself, and never parse issue references or search
    queries yourself — `scripts/intake.ts` is the only place that logic
    is allowed to live.
  - Never proceed past a nonzero exit or an empty `items` array. Both
    mean Synapse has no seed for `newton:brainstorm`.
  ```

- [ ] **Step 6: Hand off files for staging**

  This task's executor does not run git commands. Once Steps 1-5 are
  complete and Step 4's `node --test` run passes with all 6 tests
  green, the orchestrator stages exactly the files listed in this
  task's frontmatter:

  - `plugins/synapse/scripts/intake.ts`
  - `plugins/synapse/tests/intake.test.ts`
  - `plugins/synapse/skills/intake/SKILL.md`
