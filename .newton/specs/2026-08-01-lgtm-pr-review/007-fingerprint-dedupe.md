---
task: 7
slug: fingerprint-dedupe
requires: [1, 2]
status: done
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/fingerprint.ts
  - plugins/lgtm/scripts/lib/dedupe.ts
  - plugins/lgtm/tests/dedupe.test.ts
---

# Task Seven — Fingerprint & Dedupe

Read `000-overview.md` first, especially decisions 6, 13 and 14.

## Scope

Two pure modules. No filesystem, no network, no process I/O. Both
take plain data in and return plain data out; `fingerprint.ts` uses
only Node's synchronous `node:crypto` hashing, nothing else.

## Interfaces

Both modules import the `Finding`/`Criterion` shape from task 1's
`scripts/lib/types.ts` exactly as it appears in `000-overview.md`'s
Findings contract — this task does not redefine or widen it.

```ts
// scripts/lib/fingerprint.ts
export function fingerprint(finding: Finding): string;
// sha256 over { criterion, path, normalizedMessage }, hex, sliced to
// 12 chars. Excludes `line` (decision 13: a rebase shifts every line,
// and the same finding must not resurface as "new") and `severity`
// (a re-scored severity is still the same finding).

export function marker(fp: string): string;
// -> `<!-- lgtm:v1:${fp} -->`, an HTML comment GitHub renders as
// nothing.

export function parseMarkers(body: string): string[];
// Extracts every v1 fingerprint from a comment body. Tolerates a
// body with no marker, one marker, several markers, or unrelated
// HTML comments from other tools.

// scripts/lib/dedupe.ts
// Exports no weight table. Decision 5's fixed weights are declared
// exactly once, as `CRITERION_WEIGHTS` in task 1's `types.ts`;
// dedupe.ts imports that table for its overlap-resolution weight
// comparison.

export function resolveOverlaps(findings: Finding[]): Finding[];
// Decision 6: when two findings share the same path + line + side,
// only the one from the highest-weighted criterion survives. Findings
// from the winning criterion are never deduped against each other.
// Order of survivors is preserved.

export function suppressPosted(
  findings: Finding[],
  postedFingerprints: ReadonlySet<string>,
): Finding[];
// Decision 13/14: drops any finding whose fingerprint(finding) is
// already in postedFingerprints, so a re-run never reposts a finding
// that already has a live comment, even across a rebase.
```

Downstream consumers, so the exact names above are load-bearing:

- Task 8 (`aggregate.ts`) calls `resolveOverlaps` before scoring
  (decision 6 must run before deductions are summed); for the
  weighted total (decision 5) it imports `CRITERION_WEIGHTS` from
  task 1's `types.ts` directly — the single declaration site, not
  this module.
- Task 9 (`submit-review.ts`) calls `fingerprint` and `marker` to
  append `<!-- lgtm:v1:<fp> -->` to every new inline comment body it
  POSTs.
- Task 10 (`resolve-threads.ts`) calls `parseMarkers` on each existing
  review comment's body to recover its fingerprint, and uses
  `suppressPosted`'s logic (or the fingerprint set it builds) to tell
  already-posted findings apart from new ones — a marker with no
  matching finding in the current run is a candidate to auto-resolve
  (decision 14; the "no non-`lgtm` replies" check itself lives in task
  10, not here).

Message normalization (internal to `fingerprint.ts`, not separately
exported): lowercase, collapse runs of whitespace to one space, unwrap
backtick code spans — `` `req.body.email` `` and `req.body.email`
normalize identically, keeping the quoted text instead of deleting it,
so a trivial rewording (spacing, case, whether a term is back-ticked)
does not defeat dedup.

## Steps

- [ ] **Step 1: Write the failing tests.**

  Create `plugins/lgtm/tests/dedupe.test.ts`:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import type { Finding } from '../scripts/lib/types.ts';
  import { fingerprint, marker, parseMarkers } from '../scripts/lib/fingerprint.ts';
  import { resolveOverlaps, suppressPosted } from '../scripts/lib/dedupe.ts';

  function finding(overrides: Partial<Finding> = {}): Finding {
    return {
      criterion: 'spec',
      severity: 'medium',
      path: 'src/a.ts',
      line: 10,
      side: 'RIGHT',
      message: 'Missing validation on `email` field',
      ...overrides,
    };
  }

  test('fingerprint is a 12-character lowercase hex string', () => {
    assert.match(fingerprint(finding()), /^[0-9a-f]{12}$/);
  });

  test('fingerprint is stable for the identical finding', () => {
    assert.equal(fingerprint(finding()), fingerprint(finding()));
  });

  test('fingerprint ignores the line number', () => {
    assert.equal(fingerprint(finding({ line: 10 })), fingerprint(finding({ line: 999 })));
  });

  test('fingerprint ignores case and whitespace differences in the message', () => {
    const a = finding({ message: 'Missing validation on email field' });
    const b = finding({ message: '  missing   VALIDATION on email field  ' });
    assert.equal(fingerprint(a), fingerprint(b));
  });

  test('fingerprint unwraps backtick code spans without deleting their contents', () => {
    const a = finding({ message: 'Add a null check for `req.body.email`' });
    const b = finding({ message: 'Add a null check for req.body.email' });
    assert.equal(fingerprint(a), fingerprint(b));
  });

  test('fingerprint changes when the criterion, path or message meaningfully differs', () => {
    assert.notEqual(fingerprint(finding({ criterion: 'spec' })), fingerprint(finding({ criterion: 'quality' })));
    assert.notEqual(fingerprint(finding({ path: 'src/a.ts' })), fingerprint(finding({ path: 'src/b.ts' })));
    assert.notEqual(
      fingerprint(finding({ message: 'Missing validation on email field' })),
      fingerprint(finding({ message: 'Missing validation on password field' })),
    );
  });

  test('marker wraps a fingerprint in the v1 HTML comment format', () => {
    assert.equal(marker('abc123abc123'), '<!-- lgtm:v1:abc123abc123 -->');
  });

  test('parseMarkers tolerates none, one, several and foreign HTML comments', () => {
    assert.deepEqual(parseMarkers('Looks good, just one nit.'), []);
    assert.deepEqual(parseMarkers('Missing validation.\n\n<!-- lgtm:v1:abc123abc123 -->'), ['abc123abc123']);
    assert.deepEqual(
      parseMarkers('<!-- lgtm:v1:aaaaaaaaaaaa --> one\n<!-- lgtm:v1:bbbbbbbbbbbb --> two'),
      ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'],
    );
    assert.deepEqual(parseMarkers('<!-- other-tool:xyz --> hello\n<!-- lgtm:v1:cccccccccccc -->'), ['cccccccccccc']);
  });

  test('marker and parseMarkers round-trip a real fingerprint', () => {
    const fp = fingerprint(finding());
    assert.deepEqual(parseMarkers(marker(fp)), [fp]);
  });

  test('resolveOverlaps keeps only the higher-weighted criterion at an identical location', () => {
    const specFinding = finding({ criterion: 'spec', message: 'contract mismatch' });
    const qualityFinding = finding({ criterion: 'quality', message: 'nesting too deep' });
    assert.deepEqual(resolveOverlaps([qualityFinding, specFinding]), [specFinding]);
  });

  test('resolveOverlaps preserves the original relative order of survivors', () => {
    const a = finding({ path: 'a.ts', line: 1, criterion: 'spec' });
    const dupLoser = finding({ path: 'a.ts', line: 1, criterion: 'patterns', message: 'style nit' });
    const b = finding({ path: 'b.ts', line: 1, criterion: 'security' });
    assert.deepEqual(resolveOverlaps([a, dupLoser, b]), [a, b]);
  });

  test('resolveOverlaps leaves findings at different lines, or different sides of one line, untouched', () => {
    const a = finding({ line: 1 });
    const b = finding({ line: 2, criterion: 'security' });
    assert.deepEqual(resolveOverlaps([a, b]), [a, b]);
    const left = finding({ side: 'LEFT', criterion: 'quality' });
    const right = finding({ side: 'RIGHT', criterion: 'spec' });
    assert.deepEqual(resolveOverlaps([left, right]), [left, right]);
  });

  test('resolveOverlaps keeps every finding when the top criterion reports more than one at a location', () => {
    const first = finding({ criterion: 'spec', message: 'contract mismatch' });
    const second = finding({ criterion: 'spec', message: 'missing edge case' });
    assert.deepEqual(resolveOverlaps([first, second]), [first, second]);
  });

  test('resolveOverlaps of an empty array is an empty array', () => {
    assert.deepEqual(resolveOverlaps([]), []);
  });

  test('suppressPosted removes only findings whose fingerprint is already posted', () => {
    const f = finding();
    assert.deepEqual(suppressPosted([f], new Set([fingerprint(f)])), []);
    assert.deepEqual(suppressPosted([f], new Set(['0000000000cc'])), [f]);
  });

  test('suppressPosted keeps everything when the posted set is empty', () => {
    const findings = [finding({ line: 1 }), finding({ line: 2, criterion: 'security' })];
    assert.deepEqual(suppressPosted(findings, new Set()), findings);
  });

  test('suppressPosted survives a rebase: a shifted line still matches the fingerprint posted before it', () => {
    const beforeRebase = finding({ line: 10 });
    const afterRebase = finding({ line: 47 });
    assert.deepEqual(suppressPosted([afterRebase], new Set([fingerprint(beforeRebase)])), []);
  });
  ```

- [ ] **Step 2: Run it — it must fail (neither module exists yet).**

  ```bash
  node --test plugins/lgtm/tests/dedupe.test.ts
  ```

  Expected: the process exits non-zero and prints
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../plugins/lgtm/scripts/lib/fingerprint.ts' imported from
  '.../plugins/lgtm/tests/dedupe.test.ts'` (the first unresolved
  import wins), followed by a TAP summary ending in:

  ```
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

- [ ] **Step 3: Implement `plugins/lgtm/scripts/lib/fingerprint.ts`.**

  ```ts
  import { createHash } from 'node:crypto';
  import type { Finding } from './types.ts';

  const FINGERPRINT_LENGTH = 12;
  const MARKER_PATTERN = /<!-- lgtm:v1:([0-9a-f]{12}) -->/g;

  /** Lowercase, collapse whitespace, unwrap backtick code spans (keep
   *  their text) so trivial rewording does not change the fingerprint. */
  function normalizeMessage(message: string): string {
    return message
      .replace(/`([^`]*)`/g, '$1')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Stable identity for a finding across re-runs. Excludes `line`
   * (decision 13) and `severity` (a re-scored severity is still the
   * same finding). JSON.stringify keeps the three fields from running
   * together at their boundaries (path "a" + message "bc" cannot
   * collide with path "ab" + "c").
   */
  export function fingerprint(finding: Finding): string {
    const payload = JSON.stringify({
      criterion: finding.criterion,
      path: finding.path,
      message: normalizeMessage(finding.message),
    });
    return createHash('sha256').update(payload).digest('hex').slice(0, FINGERPRINT_LENGTH);
  }

  /** Wraps a fingerprint in the HTML comment GitHub renders as nothing. */
  export function marker(fp: string): string {
    return `<!-- lgtm:v1:${fp} -->`;
  }

  /** Extracts every v1 fingerprint marker from a comment body. */
  export function parseMarkers(body: string): string[] {
    return Array.from(body.matchAll(MARKER_PATTERN), (m) => m[1]);
  }
  ```

- [ ] **Step 4: Run it again — it must still fail, now on `dedupe.ts`.**

  ```bash
  node --test plugins/lgtm/tests/dedupe.test.ts
  ```

  Expected: `fingerprint.ts` now resolves, so the failure boundary
  moves forward one module: the process exits non-zero and prints
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../plugins/lgtm/scripts/lib/dedupe.ts' imported from
  '.../plugins/lgtm/tests/dedupe.test.ts'`, followed by the same TAP
  shape as Step 2:

  ```
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

- [ ] **Step 5: Implement `plugins/lgtm/scripts/lib/dedupe.ts`.**

  ```ts
  import type { Finding } from './types.ts';
  import { CRITERION_WEIGHTS } from './types.ts';
  import { fingerprint } from './fingerprint.ts';

  // Decision 5's fixed weight table is declared exactly once, as
  // CRITERION_WEIGHTS in task 1's types.ts — imported above, never
  // re-declared here, so the numbers cannot drift.

  function locationKey(f: Finding): string {
    return `${f.path}:${f.line}:${f.side}`;
  }

  /**
   * Decision 6: when two findings share the same path + line + side,
   * only the highest-weighted criterion's finding survives — the rest
   * are dropped so one defect never produces two deductions and two
   * inline comments. A criterion may legitimately raise more than one
   * finding at the same location; those are never deduped against
   * each other. Relative order of survivors is preserved.
   */
  export function resolveOverlaps(findings: Finding[]): Finding[] {
    const maxWeight = new Map<string, number>();
    for (const f of findings) {
      const key = locationKey(f);
      const weight = CRITERION_WEIGHTS[f.criterion];
      if (weight > (maxWeight.get(key) ?? -Infinity)) maxWeight.set(key, weight);
    }
    return findings.filter((f) => CRITERION_WEIGHTS[f.criterion] === maxWeight.get(locationKey(f)));
  }

  /**
   * Decision 13/14: drops any finding whose fingerprint already
   * exists among `postedFingerprints` (extracted via `parseMarkers`
   * from the PR's existing review comments), so a re-run never
   * reposts a finding that already has a live comment — even if a
   * rebase moved its line.
   */
  export function suppressPosted(findings: Finding[], postedFingerprints: ReadonlySet<string>): Finding[] {
    return findings.filter((f) => !postedFingerprints.has(fingerprint(f)));
  }
  ```

- [ ] **Step 6: Run it again — it must pass.**

  ```bash
  node --test plugins/lgtm/tests/dedupe.test.ts
  ```

  Expected TAP summary (17 tests — the weight table's values are
  asserted by task 1's own test suite, not re-asserted here):

  ```
  ℹ tests 17
  ℹ pass 17
  ℹ fail 0
  ```

- [ ] **Step 7: Run with the coverage gate scoped to this task's own files.**

  ```bash
  node --test --experimental-test-coverage \
    --test-coverage-include='plugins/lgtm/scripts/lib/**' \
    --test-coverage-lines=95 --test-coverage-functions=95 \
    plugins/lgtm/tests/dedupe.test.ts
  ```

  Expected: `ℹ tests 17`, `ℹ pass 17`, `ℹ fail 0`, followed by a
  coverage report whose `dedupe.ts`, `fingerprint.ts`, `types.ts` and
  `all files` rows each read `100.00` in every column (`types.ts`
  appears because dedupe.ts value-imports `CRITERION_WEIGHTS` from
  it; being only const tables, it is fully covered on load):

  ```
  ℹ start of coverage report
  ℹ -----------------------------------------------------------------
  ℹ file             | line % | branch % | funcs % | uncovered lines
  ℹ -----------------------------------------------------------------
  ℹ scripts          |        |          |         |
  ℹ  lib             |        |          |         |
  ℹ   dedupe.ts      | 100.00 |   100.00 |  100.00 |
  ℹ   fingerprint.ts | 100.00 |   100.00 |  100.00 |
  ℹ   types.ts       | 100.00 |   100.00 |  100.00 |
  ℹ -----------------------------------------------------------------
  ℹ all files        | 100.00 |   100.00 |  100.00 |
  ℹ -----------------------------------------------------------------
  ℹ end of coverage report
  ```

  Node's coverage report only lists files actually loaded during the
  run, so scoping the include glob this way is safe even while
  sibling wave-2 tasks (3, 4, 11) add other files under
  `plugins/lgtm/scripts/lib/` in parallel — an unloaded sibling file
  never appears here.

- [ ] **Step 8: Hand off files for staging.**

  This task's executor does not run git commands. Once Steps 1–7 are
  complete and Step 7's coverage report reads `100.00` across every
  column, the orchestrator stages exactly the files listed in this
  task's frontmatter:

  - `plugins/lgtm/scripts/lib/fingerprint.ts`
  - `plugins/lgtm/scripts/lib/dedupe.ts`
  - `plugins/lgtm/tests/dedupe.test.ts`
