---
task: 9
slug: self-review-script
requires: [1]
status: done
model: sonnet
effort: medium
skills: []
files:
  - plugins/synapse/scripts/self-review.ts
  - plugins/synapse/scripts/lib/review-fallback.ts
  - plugins/synapse/tests/review-fallback.test.ts
---

# Task Nine — Self-review script

Read `000-overview.md` first.

Decision 12 puts one GitHub identity on both sides of the PR — Synapse
opens it and reviews it — so GitHub rejects the `APPROVE` review with an
HTTP 422 reading `Can not approve your own pull request` (Decision 13,
verified). `plugins/lgtm/scripts/submit-review.ts` has no fallback: it just
logs `gh`'s non-zero exit and returns 2. This task builds a thin wrapper,
`plugins/synapse/scripts/self-review.ts`, that shells out to lgtm's
`submit-review.ts` unmodified as a subprocess, retrying once with the
verdict downgraded to `COMMENT` on that one rejection — GitHub always
accepts a `COMMENT` review from the PR's own author. Requires only task 1,
for `plugins/synapse/`'s directory layout; no other Synapse task's files
are needed.

## Interfaces

### Consumed — `plugins/lgtm/scripts/submit-review.ts` (invoked as an unmodified subprocess, never imported)

```
node <path-to-lgtm>/scripts/submit-review.ts --pr <n> --aggregate <path> --diff <path>
```

Read directly from `plugins/lgtm/scripts/submit-review.ts`:
- `--aggregate <path>` is a serialized `AggregateOutput` JSON file (fields:
  `perCriterion`, `total`, `verdict: 'APPROVE' | 'COMMENT'`, `unverified`,
  `toPost`, `overflow`, `toResolve`). `--diff <path>` is the raw diff text.
- stdout on success (exit `0`): one JSON line —
  `{ "event", "reviewId", "htmlUrl", "inlineCount", "unanchoredCount" }`.
- Exit `1`: its own CLI/input validation failed (bad `--pr`, unreadable
  `--aggregate`/`--diff`, or a non-`AggregateOutput` file) —
  `console.error('submit-review: ' + message)`, `gh` never called.
- Exit `2`: `gh` exited non-zero —
  `` console.error(`submit-review: gh exited ${code}: ${stderr.trim()}`) ``.
  Only path a GitHub-originated error string (incl. the Decision-13 422
  message) reaches this script's stderr.
- `event` in the payload is copied 1:1 from `AggregateOutput.verdict` by
  `review-payload.ts`'s `buildReviewPayload` — confirmed no separate flag
  sets `event` independently. So the only way to force `COMMENT` is an
  aggregate whose `verdict` already reads `"COMMENT"`.

### Produced — `plugins/synapse/scripts/lib/review-fallback.ts` (pure, no I/O)

```ts
export function isSelfApprovalRejection(stderr: string): boolean;
export function buildFallbackAggregate(aggregate: Record<string, unknown>): Record<string, unknown>;
```

`isSelfApprovalRejection` matches the verbatim substring `Can not approve
your own pull request` (Decision 13) anywhere in a stderr string.
`buildFallbackAggregate` returns a shallow copy of its input with `verdict`
overwritten to `"COMMENT"`, every other key untouched. Both treat the
aggregate as an unknown-shaped `Record<string, unknown>` — this file never
imports `AggregateOutput` or anything else from `plugins/lgtm`. This is the
first task in the plan to touch `lgtm`, so no earlier task actually
established this idiom; this file's boundary is the precedent, in the same
spirit as tasks 003/004/005 never importing a shared `gh.ts` across
Synapse's own task boundaries (see `005-branch-protection-preflight.md`'s
file-list correction).

### Produced — `plugins/synapse/scripts/self-review.ts` CLI (task 010's contract)

```
node plugins/synapse/scripts/self-review.ts --pr <n> --aggregate <path> --diff <path>
```

- stdout on success: the same JSON shape `submit-review.ts` prints, plus one
  extra field: `{ "event", "reviewId", "htmlUrl", "inlineCount", "unanchoredCount", "fallbackApplied" }`.
  `fallbackApplied` is `true` only when the `COMMENT`-downgrade retry is the
  call that actually succeeded.
- Exit codes mirror `submit-review.ts`'s convention: `0` on success; `1`
  when this script's own `--pr`/`--aggregate`/`--diff` parsing fails
  (nothing spawned yet); `2` when the underlying subprocess call fails
  unrecoverably — a non-self-approval first failure, an already-`"COMMENT"`
  aggregate (nothing left to downgrade), or a failed fallback retry.
- Resolves lgtm's script path as
  `resolve(dirname(fileURLToPath(import.meta.url)), '../../lgtm/scripts/submit-review.ts')`
  — `plugins/synapse` and `plugins/lgtm` are siblings under `plugins/`
  (Decision 1), spawned via `node <path> ...`, never imported.
- No test file covers `self-review.ts` (frontmatter `files:` lists only
  `review-fallback.test.ts`). Its only non-trivial logic already lives in,
  and is fully covered by, `review-fallback.ts`; Steps 7-9 verify its wiring
  against real fixtures. **Testability note (deviation, documented):**
  `main` still takes an optional `runSubmitReview` param (default
  `defaultSubmitReviewRunner`), matching the injectable shape
  `submit-review.ts` uses for its own `GhRunner`/`defaultGhRunner` — task
  006's same deviation for `intake.ts`'s `main` — so the retry orchestration
  is unit-testable later without a real subprocess, even though no test
  exercises it now.

## Out of scope

- Running `fetch-pr.ts`, `resolve-spec.ts`, dispatching lgtm's five
  criterion agents, or running `aggregate.ts` — this task's scripts receive
  an already-built aggregate and diff file; they never build one.
- Calling `resolve-threads.ts`, opening/promoting the draft PR, looping back
  into `newton:work`, or escalating to a human — all task 010 (`synapse:ship`,
  not yet written).

## Steps

- [ ] **Step 1: Write the failing test for `review-fallback.ts`**

  Create `plugins/synapse/tests/review-fallback.test.ts`:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { isSelfApprovalRejection, buildFallbackAggregate } from '../scripts/lib/review-fallback.ts';

  test('isSelfApprovalRejection returns true when stderr contains the verbatim GitHub 422 message', () => {
    const stderr = 'submit-review: gh exited 2: gh: Can not approve your own pull request (HTTP 422)\n';
    assert.equal(isSelfApprovalRejection(stderr), true);
  });

  test('isSelfApprovalRejection returns false for an unrelated gh failure', () => {
    const stderr = 'submit-review: gh exited 2: HTTP 500: Internal Server Error\n';
    assert.equal(isSelfApprovalRejection(stderr), false);
  });

  test('isSelfApprovalRejection returns false for an empty string', () => {
    assert.equal(isSelfApprovalRejection(''), false);
  });

  test('buildFallbackAggregate overwrites verdict to COMMENT and preserves every other key', () => {
    const original = { verdict: 'APPROVE', total: 98, perCriterion: { spec: 100 }, toPost: [], overflow: [], unverified: 0 };
    const fallback = buildFallbackAggregate(original);
    assert.deepEqual(fallback, { ...original, verdict: 'COMMENT' });
  });

  test('buildFallbackAggregate does not mutate the original object', () => {
    const original = { verdict: 'APPROVE', total: 98 };
    buildFallbackAggregate(original);
    assert.equal(original.verdict, 'APPROVE');
  });

  test('buildFallbackAggregate is a no-op on verdict when the input is already COMMENT', () => {
    const original = { verdict: 'COMMENT', total: 40, findings: ['x'] };
    const fallback = buildFallbackAggregate(original);
    assert.deepEqual(fallback, original);
  });
  ```

- [ ] **Step 2: Run the test, confirm it fails on the missing module**

  ```bash
  node --test plugins/synapse/tests/review-fallback.test.ts
  ```

  Verified (real output, exit code `1`):

  ```
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/synapse/scripts/lib/review-fallback.ts' imported from .../plugins/synapse/tests/review-fallback.test.ts
  ...
  ✖ plugins/synapse/tests/review-fallback.test.ts (52.834659ms)
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

- [ ] **Step 3: Implement `plugins/synapse/scripts/lib/review-fallback.ts`**

  ```ts
  const SELF_APPROVAL_SUBSTRING = 'Can not approve your own pull request';

  /**
   * True when stderr indicates GitHub rejected the review because it came
   * from the same identity that opened the PR (HTTP 422, Decision 13).
   * Matches the verbatim substring GitHub itself returns.
   */
  export function isSelfApprovalRejection(stderr: string): boolean {
    return stderr.includes(SELF_APPROVAL_SUBSTRING);
  }

  /**
   * Returns a shallow copy of `aggregate` with `verdict` overwritten to
   * "COMMENT". Treats the input as an unknown-shaped record — never imports
   * lgtm's AggregateOutput type, only reads/writes the `verdict` key by
   * name. Pure — no file I/O, no subprocess spawning.
   */
  export function buildFallbackAggregate(aggregate: Record<string, unknown>): Record<string, unknown> {
    return { ...aggregate, verdict: 'COMMENT' };
  }
  ```

- [ ] **Step 4: Run the test again, confirm it passes**

  ```bash
  node --test plugins/synapse/tests/review-fallback.test.ts
  ```

  Verified (real output, exit code `0`):

  ```
  ✔ isSelfApprovalRejection returns true when stderr contains the verbatim GitHub 422 message (0.658451ms)
  ✔ isSelfApprovalRejection returns false for an unrelated gh failure (0.114712ms)
  ✔ isSelfApprovalRejection returns false for an empty string (0.053401ms)
  ✔ buildFallbackAggregate overwrites verdict to COMMENT and preserves every other key (0.867864ms)
  ✔ buildFallbackAggregate does not mutate the original object (0.152882ms)
  ✔ buildFallbackAggregate is a no-op on verdict when the input is already COMMENT (0.068401ms)
  ℹ tests 6
  ℹ pass 6
  ℹ fail 0
  ```

- [ ] **Step 5: Run the coverage-scoped verification**

  ```bash
  node --test --experimental-test-coverage \
    --test-coverage-include='plugins/synapse/scripts/lib/review-fallback.ts' \
    --test-coverage-lines=95 --test-coverage-functions=95 \
    plugins/synapse/tests/review-fallback.test.ts
  ```

  Verified (real output, exit code `0`):

  ```
  ℹ tests 6
  ℹ pass 6
  ℹ fail 0
  ℹ start of coverage report
  ℹ -----------------------------------------------------------------------
  ℹ file                   | line % | branch % | funcs % | uncovered lines
  ℹ -----------------------------------------------------------------------
  ℹ     review-fallback.ts | 100.00 |   100.00 |  100.00 |
  ℹ -----------------------------------------------------------------------
  ℹ all files              | 100.00 |   100.00 |  100.00 |
  ℹ -----------------------------------------------------------------------
  ℹ end of coverage report
  ```

- [ ] **Step 6: Implement `plugins/synapse/scripts/self-review.ts`**

  ```ts
  import { spawn } from 'node:child_process';
  import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
  import { tmpdir } from 'node:os';
  import { dirname, join, resolve } from 'node:path';
  import { fileURLToPath } from 'node:url';
  import { buildFallbackAggregate, isSelfApprovalRejection } from './lib/review-fallback.ts';

  const SELF_DIR = dirname(fileURLToPath(import.meta.url));
  // plugins/synapse and plugins/lgtm are siblings under plugins/ (Decision 1); subprocess only, never imported.
  const LGTM_SUBMIT_REVIEW_PATH = resolve(SELF_DIR, '../../lgtm/scripts/submit-review.ts');

  interface CliArgs {
    pr: number;
    aggregatePath: string;
    diffPath: string;
  }

  export function parseCliArgs(argv: string[]): CliArgs {
    const flags = new Map<string, string>();
    for (let i = 0; i < argv.length; i += 2) {
      const key = argv[i];
      const value = argv[i + 1];
      if (!key?.startsWith('--') || value === undefined) throw new Error(`unpaired argument: ${key ?? '(none)'}`);
      flags.set(key, value);
    }
    const pr = Number(flags.get('--pr'));
    const aggregatePath = flags.get('--aggregate');
    const diffPath = flags.get('--diff');
    if (!Number.isInteger(pr) || pr <= 0) throw new Error('--pr must be a positive integer');
    if (!aggregatePath) throw new Error('--aggregate <path> is required');
    if (!diffPath) throw new Error('--diff <path> is required');
    return { pr, aggregatePath, diffPath };
  }

  export interface SubmitReviewResult {
    code: number;
    stdout: string;
    stderr: string;
  }

  export type SubmitReviewRunner = (pr: number, aggregatePath: string, diffPath: string) => Promise<SubmitReviewResult>;

  export const defaultSubmitReviewRunner: SubmitReviewRunner = (pr, aggregatePath, diffPath) =>
    new Promise((resolvePromise) => {
      const child = spawn(
        'node',
        [LGTM_SUBMIT_REVIEW_PATH, '--pr', String(pr), '--aggregate', aggregatePath, '--diff', diffPath],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => { stdout += String(chunk); });
      child.stderr.on('data', (chunk) => { stderr += String(chunk); });
      child.on('error', (err) => resolvePromise({ code: 1, stdout, stderr: String(err) }));
      child.on('close', (code) => resolvePromise({ code: code ?? 1, stdout, stderr }));
    });

  export async function main(
    argv: string[],
    runSubmitReview: SubmitReviewRunner = defaultSubmitReviewRunner,
  ): Promise<number> {
    let args: CliArgs;
    try {
      args = parseCliArgs(argv);
    } catch (err) {
      console.error(`self-review: ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }

    const first = await runSubmitReview(args.pr, args.aggregatePath, args.diffPath);
    if (first.code === 0) {
      console.log(JSON.stringify({ ...JSON.parse(first.stdout), fallbackApplied: false }));
      return 0;
    }

    let originalAggregate: Record<string, unknown>;
    try {
      originalAggregate = JSON.parse(readFileSync(args.aggregatePath, 'utf8')) as Record<string, unknown>;
    } catch {
      console.error(`self-review: submit-review exited ${first.code}: ${first.stderr.trim()}`);
      return 2;
    }

    const canFallback = isSelfApprovalRejection(first.stderr) && originalAggregate.verdict !== 'COMMENT';
    if (!canFallback) {
      console.error(`self-review: submit-review exited ${first.code}: ${first.stderr.trim()}`);
      return 2;
    }

    const fallbackAggregate = buildFallbackAggregate(originalAggregate);
    const dir = mkdtempSync(join(tmpdir(), 'synapse-self-review-'));
    const fallbackPath = join(dir, 'aggregate-comment.json');
    writeFileSync(fallbackPath, JSON.stringify(fallbackAggregate));

    const retry = await runSubmitReview(args.pr, fallbackPath, args.diffPath);
    if (retry.code !== 0) {
      console.error(`self-review: fallback submit-review exited ${retry.code}: ${retry.stderr.trim()}`);
      return 2;
    }
    console.log(JSON.stringify({ ...JSON.parse(retry.stdout), fallbackApplied: true }));
    return 0;
  }

  if (import.meta.main) process.exit(await main(process.argv.slice(2)));
  ```

- [ ] **Step 7: Manually verify the own-CLI-validation paths (no `gh`/network involved)**

  ```bash
  node plugins/synapse/scripts/self-review.ts --pr abc --aggregate x.json --diff x.diff
  echo "exit: $?"
  ```

  Verified (real output):

  ```
  self-review: --pr must be a positive integer
  exit: 1
  ```

  ```bash
  node plugins/synapse/scripts/self-review.ts --pr 42
  echo "exit: $?"
  ```

  Verified (real output):

  ```
  self-review: --aggregate <path> is required
  exit: 1
  ```

- [ ] **Step 8: Manually verify the unrecoverable-subprocess-failure path**

  ```bash
  node plugins/synapse/scripts/self-review.ts --pr 42 --aggregate /nonexistent/agg.json --diff /nonexistent/pr.diff
  echo "exit: $?"
  ```

  Verified (real output — `submit-review.ts` fails its file read before
  calling `gh`; no self-approval substring, surfaced unrecoverably):

  ```
  self-review: submit-review exited 1: submit-review: ENOENT: no such file or directory, open '/nonexistent/agg.json'
  exit: 2
  ```

- [ ] **Step 9: Manually verify the self-approval fallback against a stub `gh` on `PATH`**

  ```bash
  FIXDIR="$(mktemp -d)"
  mkdir -p "$FIXDIR/fakebin"
  printf '%s\n' \
    '#!/usr/bin/env bash' \
    'STDIN_JSON="$(cat)"' \
    'EVENT="$(node -e "console.log(JSON.parse(process.argv[1]).event)" "$STDIN_JSON")"' \
    'if [ "$EVENT" = "APPROVE" ]; then' \
    '  echo "gh: Can not approve your own pull request (HTTP 422)" >&2' \
    '  exit 1' \
    'fi' \
    'echo "{\"id\": 555, \"html_url\": \"https://github.com/o/r/pull/42#pullrequestreview-555\"}"' \
    'exit 0' \
    > "$FIXDIR/fakebin/gh"
  chmod +x "$FIXDIR/fakebin/gh"
  printf '{"perCriterion":{"spec":100,"security":100,"quality":100,"patterns":100,"performance":100},"total":100,"verdict":"APPROVE","unverified":0,"toPost":[],"overflow":[],"toResolve":[]}' > "$FIXDIR/aggregate.json"
  printf '' > "$FIXDIR/pr.diff"
  PATH="$FIXDIR/fakebin:$PATH" node plugins/synapse/scripts/self-review.ts --pr 42 --aggregate "$FIXDIR/aggregate.json" --diff "$FIXDIR/pr.diff"
  echo "exit: $?"
  ```

  Verified (real output — first call 422s on `APPROVE`, retry with `COMMENT` succeeds):

  ```
  {"event":"COMMENT","reviewId":555,"htmlUrl":"https://github.com/o/r/pull/42#pullrequestreview-555","inlineCount":0,"unanchoredCount":0,"fallbackApplied":true}
  exit: 0
  ```

  Now confirm a `"COMMENT"` aggregate that still hits self-approval is never
  retried (nothing left to downgrade) — original failure surfaces unchanged:

  ```bash
  printf '{"perCriterion":{"spec":80,"security":100,"quality":100,"patterns":100,"performance":100},"total":88,"verdict":"COMMENT","unverified":0,"toPost":[],"overflow":[],"toResolve":[]}' > "$FIXDIR/aggregate-comment.json"
  mkdir -p "$FIXDIR/fakebin-always422"
  printf '%s\n' \
    '#!/usr/bin/env bash' \
    'cat >/dev/null' \
    'echo "gh: Can not approve your own pull request (HTTP 422)" >&2' \
    'exit 1' \
    > "$FIXDIR/fakebin-always422/gh"
  chmod +x "$FIXDIR/fakebin-always422/gh"
  PATH="$FIXDIR/fakebin-always422:$PATH" node plugins/synapse/scripts/self-review.ts --pr 42 --aggregate "$FIXDIR/aggregate-comment.json" --diff "$FIXDIR/pr.diff"
  echo "exit: $?"
  ```

  Verified (real output):

  ```
  self-review: submit-review exited 2: submit-review: gh exited 1: gh: Can not approve your own pull request (HTTP 422)
  exit: 2
  ```

  A non-self-approval `gh` failure (e.g. `HTTP 500`) hits the same
  `canFallback === false` branch as the already-`COMMENT` case above —
  already covered by `review-fallback.test.ts`'s "returns false for an
  unrelated gh failure" test (Step 1), so it is not re-verified live here.

- [ ] **Step 10: Re-run this task's scoped tests as the final check, then hand off for staging**

  Tasks 002 and 007 both end on this task's own coverage-scoped command,
  never a result asserted against the repo-root `npm run test` glob —
  sibling wave tasks land their own tests in parallel, so a whole-repo count
  recorded here would go stale as soon as one lands. Repeat Step 5's exact
  command:

  ```bash
  node --test --experimental-test-coverage \
    --test-coverage-include='plugins/synapse/scripts/lib/review-fallback.ts' \
    --test-coverage-lines=95 --test-coverage-functions=95 \
    plugins/synapse/tests/review-fallback.test.ts
  ```

  Verified (real output, exit code `0`): same as Step 5 — `6` tests, `6`
  pass, `0` fail, `100.00`/`100.00`/`100.00` lines/branch/funcs on
  `review-fallback.ts`. For a whole-repo sanity net, run
  `node --test "plugins/*/tests/*.test.ts"` (no coverage flags) and confirm
  exit `0`, `0` failures; do not record an exact total count — it depends
  on which sibling wave tasks have landed.

  This task's executor does not run git commands. Once Steps 1-9 are
  complete and this step's run is green, the orchestrator stages exactly the
  files listed in this task's frontmatter:

  - `plugins/synapse/scripts/self-review.ts`
  - `plugins/synapse/scripts/lib/review-fallback.ts`
  - `plugins/synapse/tests/review-fallback.test.ts`
