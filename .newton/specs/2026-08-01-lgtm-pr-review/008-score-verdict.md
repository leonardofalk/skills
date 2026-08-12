---
task: 8
slug: score-verdict
requires: [1, 7]
status: done
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/score.ts
  - plugins/lgtm/scripts/aggregate.ts
  - plugins/lgtm/tests/score.test.ts
  - plugins/lgtm/tests/aggregate.test.ts
---

# Task Eight — Score Verdict

Read `000-overview.md` first.

## Interfaces

This task owns every arithmetic step between "findings exist" and "a
verdict is posted" (decision 3 — this module and its tests are the
enforcement, not prompt compliance). It imports `Criterion`, `Finding`,
`AgentResult`, `Severity`, `CRITERIA`, `CRITERION_WEIGHTS` and
`SEVERITY_DEDUCTIONS` from task 1's `scripts/lib/types.ts`, and
`fingerprint`/`marker`/`parseMarkers` plus
`resolveOverlaps`/`suppressPosted` from task 7's
`scripts/lib/fingerprint.ts` and `scripts/lib/dedupe.ts`, matching
`requires: [1, 7]`. It never redeclares `Criterion`, `Severity`,
`Finding`, `AgentResult`, `CRITERION_WEIGHTS`, `SEVERITY_DEDUCTIONS` or
`CRITERIA` — task 1 is the single declaration site for all of them, the
same way task 7's `dedupe.ts` imports `CRITERION_WEIGHTS` instead of
keeping its own copy.

`scripts/lib/score.ts` — pure, no I/O:

```ts
export function scoreCriterion(criterion: Criterion, findings: readonly Finding[]): number;
export function totalScore(perCriterion: Record<Criterion, number>): number;
export function decideVerdict(
  total: number,
  findings: readonly Finding[],
  unverifiedCount: number,
): 'APPROVE' | 'COMMENT';
```

`score.ts` does not export `CRITERIA` — it imports it from `./types.ts`
(task 1) to iterate the five criteria inside `totalScore`. Callers,
including this task's own tests and `aggregate.ts`, import `CRITERIA`
from `./types.ts` directly, never through `score.ts`.

`'REQUEST_CHANGES'` is not a member of that return type — structurally
unreachable. Step 4's sweep test fails loudly if a future edit ever
widens the union.

**Rounding, so `95.6`/`86.8`/`94.5` never flake:** `totalScore` sums
`criterionScore × weight` into an integer `weightedSum`, then returns
`Math.round(weightedSum / 10) / 10`. Never split this into
`Math.round((weightedSum / 100) * 10) / 10` — the extra `/100` can
perturb an exact `.5` tie before rounding. A single `weightedSum / 10`
is one correctly-rounded IEEE-754 division; an exact half (e.g.
`994.5 = 1989/2`) is itself exactly representable in binary, so the
division reproduces it bit-for-bit every run.

`scripts/aggregate.ts` — the CLI tasks 009/012 shell out to:

```ts
export interface AggregateInput {
  results: AgentResult[];       // one per dispatched criterion agent
  existingComments: string[];   // raw review-comment bodies, verbatim (task 5's
                                 // FetchPrResult.existingComments); 008 derives the
                                 // posted-fingerprint set itself, via task 7's
                                 // parseMarkers, deduped into a Set<string>, before
                                 // calling suppressPosted — task 5 never parses markers
  unverifiedCount: number;      // non-negative integer. Stays an externally-computed
                                 // input: task 012 (not yet finalized) will compute it
                                 // from unanswered clarifications (decision 10) plus
                                 // truncated/excluded diff content (decision 15) across
                                 // the full pipeline. 008 has no visibility into that and
                                 // cannot legitimately derive it — forwarded, not derived.
                                 // Future task 012 authors: this field is intentionally
                                 // still plain input, unlike existingComments above.
}

export interface AggregateOutput {
  perCriterion: Record<Criterion, number>;
  total: number;
  verdict: 'APPROVE' | 'COMMENT';
  unverified: number;
  toPost: Finding[];    // medium+ severity, capped at 25, sorted critical > high > medium
  overflow: Finding[];  // medium+ severity beyond the cap, same sort
  toResolve: string[];  // previously-posted fingerprints (derived from existingComments)
                         // whose finding is no longer detected
}

export class AggregateError extends Error {}
export function buildAggregate(input: AggregateInput): AggregateOutput;
export function main(argv: string[]): number;
```

**Pipeline order (score/verdict run before suppression — read
carefully).** Flatten `results[].findings` → `resolveOverlaps` (task 7,
decision 6) → score/verdict run against that pre-suppression,
cross-criterion-deduped set (`crossCriterionDeduped`) → derive
`postedFingerprints` internally as
`new Set(existingComments.flatMap(parseMarkers))` (task 7's
`parseMarkers`; a single comment body can carry more than one marker,
and the `Set` dedupes repeats across comments) → `suppressPosted` (task
7, decision 14) against that set → select inline comments from the
post-suppression survivors (`remaining`) only. This split is
deliberate: a finding that already has a live posted comment must still
contribute its severity deduction to `perCriterion`/`total` and must
still be able to block `APPROVE` via the critical/high count — it is a
real, currently-present defect — but it must never be posted a second
time. `low`-severity findings still count toward scoring but never
appear in `toPost`/`overflow` (decision 12's "floor at medium").

**`toResolve` uses the pre-suppression fingerprint set.** Compute
`stillPresent = new Set(crossCriterionDeduped.map(fingerprint))` from
the same set used for scoring, before `suppressPosted` runs, then
`toResolve = Array.from(postedFingerprints).filter(fp => !stillPresent.has(fp))`.
Using the post-suppression survivors instead would make every posted
fingerprint look "gone" and wrongly auto-resolve threads for defects
still present in the diff.

**Test scope boundary:** task 7's `dedupe.test.ts` owns the exact
matching key for both dedupe functions. Tests below treat them as
correct black boxes — fixtures use distinct `path`/`line`/`message` so
results hold regardless of the matching rule, and the one fixture that
must collide calls the real `fingerprint()` to build its own
expectation, never a hard-coded string.

**Coverage gate scope:** the repo's gate covers only
`plugins/*/scripts/lib/**`, enforcing 95% on `lib/score.ts` only — not
`scripts/aggregate.ts` (a CLI entry point, same tier as `plan-waves.ts`
in `newton`). `aggregate.ts` is still fully tested below.

## Steps

- [ ] **Step 1: Write the failing test for `lib/score.ts`.**

  Create `plugins/lgtm/tests/score.test.ts`:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { CRITERIA, type Criterion, type Finding, type Severity } from '../scripts/lib/types.ts';
  import { decideVerdict, scoreCriterion, totalScore } from '../scripts/lib/score.ts';

  function finding(criterion: Criterion, severity: Severity, overrides: Partial<Finding> = {}): Finding {
    return {
      criterion,
      severity,
      path: 'src/example.ts',
      line: 1,
      side: 'RIGHT',
      message: `${severity} finding in ${criterion}`,
      ...overrides,
    };
  }

  test('CRITERIA lists the five weighted criteria, spec first', () => {
    assert.deepEqual(CRITERIA, ['spec', 'security', 'quality', 'patterns', 'performance']);
  });

  test('scoreCriterion returns 100 when no finding belongs to the criterion', () => {
    assert.equal(scoreCriterion('spec', []), 100);
    assert.equal(scoreCriterion('spec', [finding('security', 'critical')]), 100);
  });

  test('scoreCriterion ignores findings that belong to a different criterion', () => {
    assert.equal(scoreCriterion('spec', [finding('spec', 'low'), finding('security', 'critical')]), 99);
  });

  test('scoreCriterion subtracts 50/25/8/1 for critical/high/medium/low', () => {
    assert.equal(scoreCriterion('spec', [finding('spec', 'critical')]), 50);
    assert.equal(scoreCriterion('spec', [finding('spec', 'high')]), 75);
    assert.equal(scoreCriterion('spec', [finding('spec', 'medium')]), 92);
    assert.equal(scoreCriterion('spec', [finding('spec', 'low')]), 99);
  });

  test('scoreCriterion floors at 0 and never goes negative', () => {
    const findings = [finding('spec', 'critical'), finding('spec', 'critical'), finding('spec', 'critical')];
    assert.equal(scoreCriterion('spec', findings), 0);
  });

  test('totalScore of five perfect criteria is 100', () => {
    const perCriterion: Record<Criterion, number> = {
      spec: 100, security: 100, quality: 100, patterns: 100, performance: 100,
    };
    assert.equal(totalScore(perCriterion), 100);
  });

  test('totalScore matches the overview worked example: one medium in spec -> 95.6', () => {
    const perCriterion: Record<Criterion, number> = {
      spec: 92, security: 100, quality: 100, patterns: 100, performance: 100,
    };
    assert.equal(totalScore(perCriterion), 95.6);
  });

  test('totalScore matches the overview worked example: three mediums in spec -> 86.8', () => {
    const perCriterion: Record<Criterion, number> = {
      spec: 76, security: 100, quality: 100, patterns: 100, performance: 100,
    };
    assert.equal(totalScore(perCriterion), 86.8);
  });

  test('totalScore matches the overview worked example: ten lows in spec -> 94.5', () => {
    const perCriterion: Record<Criterion, number> = {
      spec: 90, security: 100, quality: 100, patterns: 100, performance: 100,
    };
    assert.equal(totalScore(perCriterion), 94.5);
  });

  test('decideVerdict is a hard cutoff at the 90 threshold when findings are clean', () => {
    assert.equal(decideVerdict(89.9, [], 0), 'COMMENT');
    assert.equal(decideVerdict(90, [finding('spec', 'low')], 0), 'APPROVE');
  });

  test('decideVerdict blocks on any critical or high finding, or any unverified count, at a perfect total', () => {
    assert.equal(decideVerdict(100, [finding('spec', 'critical')], 0), 'COMMENT');
    assert.equal(decideVerdict(100, [finding('spec', 'high')], 0), 'COMMENT');
    assert.equal(decideVerdict(100, [], 1), 'COMMENT');
  });

  test('decideVerdict never returns anything other than APPROVE or COMMENT', () => {
    const totals = [0, 50, 89.9, 90, 94.5, 100];
    const severities: Severity[] = ['critical', 'high', 'medium', 'low'];
    const unverifiedCounts = [0, 1, 2];
    for (const total of totals) {
      for (const severity of severities) {
        for (const unverifiedCount of unverifiedCounts) {
          const verdict: string = decideVerdict(total, [finding('spec', severity)], unverifiedCount);
          assert.ok(verdict === 'APPROVE' || verdict === 'COMMENT');
        }
      }
    }
  });
  ```

- [ ] **Step 2: Run it — it must fail (module does not exist yet).**

  ```bash
  node --test plugins/lgtm/tests/score.test.ts
  ```

  Expected: exits non-zero, prints
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../plugins/lgtm/scripts/lib/score.ts'`, then a TAP summary ending:

  ```
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

- [ ] **Step 3: Implement `plugins/lgtm/scripts/lib/score.ts`.**

  ```ts
  import type { Criterion, Finding } from './types.ts';
  // Decision 5's weights and the scoring model's severity deductions are declared exactly
  // once, in task 1's types.ts — imported directly here, the same way task 7's dedupe.ts
  // imports CRITERION_WEIGHTS. Never re-declared in this file.
  import { CRITERIA, CRITERION_WEIGHTS, SEVERITY_DEDUCTIONS } from './types.ts';

  const SCORE_FLOOR = 0;
  const SCORE_CEILING = 100;
  const DECIMAL_PLACES_FACTOR = 10;
  const APPROVE_TOTAL_THRESHOLD = 90;

  /** 100 minus a fixed deduction per finding severity, floored at 0. */
  export function scoreCriterion(criterion: Criterion, findings: readonly Finding[]): number {
    const deduction = findings
      .filter((f) => f.criterion === criterion)
      .reduce((sum, f) => sum + SEVERITY_DEDUCTIONS[f.severity], 0);
    return Math.max(SCORE_FLOOR, SCORE_CEILING - deduction);
  }

  /** Weighted sum of the five criterion scores, rounded to one decimal — see Interfaces for why this is a single division. */
  export function totalScore(perCriterion: Record<Criterion, number>): number {
    const weightedSum = CRITERIA.reduce(
      (sum, criterion) => sum + perCriterion[criterion] * CRITERION_WEIGHTS[criterion],
      0,
    );
    return Math.round(weightedSum / DECIMAL_PLACES_FACTOR) / DECIMAL_PLACES_FACTOR;
  }

  /** Pure arithmetic verdict (decision 3/4). 'REQUEST_CHANGES' is unreachable — not a member of this return type. */
  export function decideVerdict(
    total: number,
    findings: readonly Finding[],
    unverifiedCount: number,
  ): 'APPROVE' | 'COMMENT' {
    const criticalCount = findings.filter((f) => f.severity === 'critical').length;
    const highCount = findings.filter((f) => f.severity === 'high').length;
    const meetsBar =
      total >= APPROVE_TOTAL_THRESHOLD && criticalCount === 0 && highCount === 0 && unverifiedCount === 0;
    return meetsBar ? 'APPROVE' : 'COMMENT';
  }
  ```

- [ ] **Step 4: Run it again — it must pass.**

  ```bash
  node --test plugins/lgtm/tests/score.test.ts
  ```

  Expected TAP summary:

  ```
  ℹ tests 12
  ℹ pass 12
  ℹ fail 0
  ```

- [ ] **Step 5: `score.ts` is complete — no staging yet.**

  This task's executor does not run git commands, and this task has a
  single commit at the very end (Step 10), not one per module. With
  Step 4's tests passing, `score.ts` and `score.test.ts` are done;
  proceed to `aggregate.ts` below. Nothing is staged here.

- [ ] **Step 6: Write the failing test for `aggregate.ts`.**

  Create `plugins/lgtm/tests/aggregate.test.ts`:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { execFileSync } from 'node:child_process';
  import { mkdtempSync, writeFileSync } from 'node:fs';
  import { tmpdir } from 'node:os';
  import { join } from 'node:path';
  import type { AgentResult, Criterion, Finding, Severity } from '../scripts/lib/types.ts';
  import { fingerprint, marker } from '../scripts/lib/fingerprint.ts';
  import { buildAggregate, AggregateError, type AggregateInput } from '../scripts/aggregate.ts';

  function finding(criterion: Criterion, severity: Severity, overrides: Partial<Finding> = {}): Finding {
    return {
      criterion,
      severity,
      path: 'src/example.ts',
      line: 1,
      side: 'RIGHT',
      message: `${severity} finding in ${criterion}`,
      ...overrides,
    };
  }

  function agentResult(criterion: Criterion, findings: Finding[]): AgentResult {
    return { criterion, findings, questions: [] };
  }

  function input(overrides: Partial<AggregateInput> = {}): AggregateInput {
    return { results: [], existingComments: [], unverifiedCount: 0, ...overrides };
  }

  test('buildAggregate scores each criterion independently and computes the weighted total', () => {
    const output = buildAggregate(input({ results: [agentResult('spec', [finding('spec', 'medium')])] }));
    assert.equal(output.perCriterion.spec, 92);
    assert.equal(output.perCriterion.security, 100);
    assert.equal(output.total, 95.6);
    assert.equal(output.verdict, 'APPROVE');
  });

  test('buildAggregate blocks approval when unverifiedCount is nonzero even with a perfect score', () => {
    const output = buildAggregate(input({ unverifiedCount: 1 }));
    assert.equal(output.total, 100);
    assert.equal(output.verdict, 'COMMENT');
    assert.equal(output.unverified, 1);
  });

  test('buildAggregate excludes low-severity findings from toPost and overflow entirely', () => {
    const output = buildAggregate(input({ results: [agentResult('spec', [finding('spec', 'low')])] }));
    assert.deepEqual(output.toPost, []);
    assert.deepEqual(output.overflow, []);
  });

  test('buildAggregate caps toPost at 25 and preserves order among equal severities in overflow', () => {
    const thirty = Array.from({ length: 30 }, (_, i) =>
      finding('spec', 'medium', { path: `src/file-${i}.ts`, message: `finding ${i}` }),
    );
    const output = buildAggregate(input({ results: [agentResult('spec', thirty)] }));
    assert.equal(output.toPost.length, 25);
    assert.equal(output.overflow.length, 5);
    assert.equal(output.toPost[0]!.message, 'finding 0');
    assert.equal(output.overflow[0]!.message, 'finding 25');
  });

  test('buildAggregate orders toPost by descending severity: critical, then high, then medium', () => {
    const findings = [finding('spec', 'medium'), finding('spec', 'critical'), finding('spec', 'low'), finding('spec', 'high')];
    const output = buildAggregate(input({ results: [agentResult('spec', findings)] }));
    assert.deepEqual(output.toPost.map((f) => f.severity), ['critical', 'high', 'medium']);
  });

  test('buildAggregate: a finding with an existing comment still scores and blocks, but is never reposted; a fixed finding resolves', () => {
    const stillOpen = finding('spec', 'high');
    const stillBlocked = buildAggregate(input({
      results: [agentResult('spec', [stillOpen])],
      existingComments: [`prior review note\n${marker(fingerprint(stillOpen))}`],
    }));
    // Score/verdict run pre-suppression: the deduction and the high-severity APPROVE
    // block both still apply even though this finding already has a posted comment.
    assert.equal(stillBlocked.perCriterion.spec, 75);
    assert.equal(stillBlocked.verdict, 'COMMENT');
    // Comment selection runs post-suppression: never repost a finding with a live comment.
    assert.deepEqual(stillBlocked.toPost, []);
    assert.deepEqual(stillBlocked.toResolve, []);

    const fixed = finding('spec', 'high', { path: 'src/other.ts' });
    const resolved = buildAggregate(input({ results: [], existingComments: [marker(fingerprint(fixed))] }));
    assert.deepEqual(resolved.toResolve, [fingerprint(fixed)]);
  });

  test('buildAggregate throws AggregateError for malformed input', () => {
    assert.throws(() => buildAggregate(input({ results: 'nope' as unknown as AgentResult[] })), AggregateError);
    assert.throws(() => buildAggregate(input({ existingComments: 'nope' as unknown as string[] })), AggregateError);
    assert.throws(() => buildAggregate(input({ unverifiedCount: -1 })), AggregateError);
  });

  const CLI = new URL('../scripts/aggregate.ts', import.meta.url).pathname;

  test('CLI reads an AggregateInput JSON file and prints the AggregateOutput JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lgtm-aggregate-'));
    const path = join(dir, 'input.json');
    writeFileSync(path, JSON.stringify(input({ results: [agentResult('spec', [finding('spec', 'medium')])] })));
    const out = execFileSync(process.execPath, [CLI, path], { encoding: 'utf8' });
    const parsed = JSON.parse(out);
    assert.equal(parsed.total, 95.6);
    assert.equal(parsed.verdict, 'APPROVE');
  });

  test('CLI exits 2 on usage errors', () => {
    assert.throws(
      () => execFileSync(process.execPath, [CLI], { encoding: 'utf8', stdio: 'pipe' }),
      (e: unknown) => (e as { status: number }).status === 2,
    );
  });
  ```

- [ ] **Step 7: Run it — it must fail (module does not exist yet).**

  ```bash
  node --test plugins/lgtm/tests/aggregate.test.ts
  ```

  Expected: exits non-zero, prints
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../plugins/lgtm/scripts/aggregate.ts'`, then a TAP summary ending:

  ```
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

- [ ] **Step 8: Implement `plugins/lgtm/scripts/aggregate.ts`.**

  ```ts
  import { readFileSync } from 'node:fs';
  import { CRITERIA, type AgentResult, type Criterion, type Finding, type Severity } from './lib/types.ts';
  import { decideVerdict, scoreCriterion, totalScore } from './lib/score.ts';
  import { fingerprint, parseMarkers } from './lib/fingerprint.ts';
  import { resolveOverlaps, suppressPosted } from './lib/dedupe.ts';

  const INLINE_COMMENT_CAP = 25;

  const SEVERITY_RANK: Record<Severity, number> = {
    critical: 3,
    high: 2,
    medium: 1,
    low: 0,
  };
  const COMMENTABLE_FLOOR = SEVERITY_RANK.medium;

  export interface AggregateInput {
    results: AgentResult[];
    existingComments: string[];
    unverifiedCount: number;
  }

  export interface AggregateOutput {
    perCriterion: Record<Criterion, number>;
    total: number;
    verdict: 'APPROVE' | 'COMMENT';
    unverified: number;
    toPost: Finding[];
    overflow: Finding[];
    toResolve: string[];
  }

  export class AggregateError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'AggregateError';
    }
  }

  function assertInput(input: AggregateInput): void {
    if (!Array.isArray(input.results)) throw new AggregateError('results must be an array of AgentResult');
    if (!Array.isArray(input.existingComments)) {
      throw new AggregateError('existingComments must be an array of comment body strings');
    }
    if (!Number.isInteger(input.unverifiedCount) || input.unverifiedCount < 0) {
      throw new AggregateError('unverifiedCount must be a non-negative integer');
    }
  }

  export function buildAggregate(input: AggregateInput): AggregateOutput {
    assertInput(input);
    const allFindings = input.results.flatMap((result) => result.findings);
    const crossCriterionDeduped = resolveOverlaps(allFindings);

    // Score/verdict run against the pre-suppression, cross-criterion-deduped set: a
    // finding that already has a live posted comment still affects scoring and can
    // still block APPROVE — see Interfaces "Pipeline order".
    const perCriterion = Object.fromEntries(
      CRITERIA.map((criterion) => [criterion, scoreCriterion(criterion, crossCriterionDeduped)]),
    ) as Record<Criterion, number>;
    const total = totalScore(perCriterion);
    const verdict = decideVerdict(total, crossCriterionDeduped, input.unverifiedCount);

    // Posted-fingerprint set derived here from raw comment bodies (task 5's
    // existingComments) via task 7's parseMarkers; a comment can carry more than one
    // marker, so this flatMaps, and the Set naturally dedupes repeats.
    const postedFingerprints = new Set(input.existingComments.flatMap(parseMarkers));
    // Comment selection runs against the post-suppression survivors only: a finding
    // with a live comment is never reposted, even though it still contributed to the
    // score above.
    const remaining = suppressPosted(crossCriterionDeduped, postedFingerprints);
    const commentable = remaining
      .filter((f) => SEVERITY_RANK[f.severity] >= COMMENTABLE_FLOOR)
      .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
    const toPost = commentable.slice(0, INLINE_COMMENT_CAP);
    const overflow = commentable.slice(INLINE_COMMENT_CAP);

    // toResolve uses the pre-suppression fingerprint set — see Interfaces "toResolve" note.
    const stillPresent = new Set(crossCriterionDeduped.map(fingerprint));
    const toResolve = Array.from(postedFingerprints).filter((fp) => !stillPresent.has(fp));

    return { perCriterion, total, verdict, unverified: input.unverifiedCount, toPost, overflow, toResolve };
  }

  export function main(argv: string[]): number {
    const [inputPath, ...rest] = argv;
    if (inputPath === undefined || rest.length > 0) {
      process.stderr.write('usage: aggregate.ts <input-json-path>\n');
      return 2;
    }
    try {
      const raw = readFileSync(inputPath, 'utf8');
      const output = buildAggregate(JSON.parse(raw) as AggregateInput);
      process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
      return 0;
    } catch (e) {
      if (e instanceof AggregateError) {
        process.stderr.write(`${e.message}\n`);
        return 1;
      }
      throw e;
    }
  }

  if (import.meta.main) process.exit(main(process.argv.slice(2)));
  ```

- [ ] **Step 9: Run it again — it must pass.**

  ```bash
  node --test plugins/lgtm/tests/aggregate.test.ts
  ```

  Expected TAP summary:

  ```
  ℹ tests 9
  ℹ pass 9
  ℹ fail 0
  ```

- [ ] **Step 10: Hand off files for staging.**

  This task's executor does not run git commands. Once Steps 1–9 are
  complete and Step 11's full-suite coverage regression check (below)
  also passes cleanly, the orchestrator stages exactly the files
  listed in this task's frontmatter:

  - `plugins/lgtm/scripts/lib/score.ts`
  - `plugins/lgtm/scripts/aggregate.ts`
  - `plugins/lgtm/tests/score.test.ts`
  - `plugins/lgtm/tests/aggregate.test.ts`

- [ ] **Step 11: Run the full suite with the coverage gate — a regression check.**

  ```bash
  npm run test
  ```

  Expected: exits `0`; TAP summary shows `ℹ fail 0`; the coverage row
  for `plugins/lgtm/scripts/lib/score.ts` shows `% Lines` and `% Funcs`
  at `95.00` or higher (total `tests N` varies with other `lib/**`
  files from tasks 1/3/4/7 — only `fail 0` and score.ts's own coverage
  columns are the pass/fail bar here).

## Verification

`score.ts` and `aggregate.ts` are ready for task 009 (consumes
`toPost`/`overflow`) and task 012 (invokes the CLI; output field is
`unverified`, not `unverifiedCount`, which is input-only).
