---
task: 9
slug: submit-review
requires: [4, 8]
status: done
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/review-payload.ts
  - plugins/lgtm/scripts/submit-review.ts
  - plugins/lgtm/tests/review-payload.test.ts
---

# Task Nine — Submit Review

Read `000-overview.md` first. Requires: Task 004 (hunk-parser), Task 008 (score-verdict).

Build and POST the single atomic GitHub review. `scripts/lib/review-payload.ts` is the pure payload builder; `scripts/submit-review.ts` is the CLI that task 012's SKILL.md shells out to **after** the mandatory user confirmation (Decision 17 — the gate lives in the skill, not here; this script never prompts, being invoked *is* the consent signal).

## Interfaces

### Consumed — task 004, `scripts/lib/hunks.ts`

```ts
export interface FileDiff { path: string; oldPath: string | null; isBinary: boolean; hunks: Hunk[]; sizeBytes: number }
export function parseDiff(diffText: string): FileDiff[];
export function isCommentable(files: FileDiff[], path: string, line: number, side: 'LEFT' | 'RIGHT'): boolean;
```

`POST /repos/{owner}/{repo}/pulls/{n}/reviews` has no partial success: one comment anchored outside the diff 422s the whole review. `isCommentable` guards every `comments[]` entry; a finding failing the guard must not vanish silently — it is routed into the summary body under a disclosure section.

### Consumed — task 008, `scripts/aggregate.ts`

```ts
export interface AggregateOutput {
  perCriterion: Record<Criterion, number>;
  total: number;
  verdict: 'APPROVE' | 'COMMENT';
  unverified: number;
  toPost: Finding[];    // medium+, capped at 25, sorted critical > high > medium
  overflow: Finding[];  // medium+ beyond the cap, same sort
  toResolve: string[];  // consumed by task 010; task 009 ignores it
}
```

Import as `import type` only — erased by type stripping, so importing never executes the aggregate CLI. 008 already applied the medium floor, 25 cap and severity sort (Decision 12); this task maps `toPost` 1:1 and never re-derives, re-filters or re-sorts. When an unanchorable finding frees a slot, no `overflow` item is promoted — that would re-derive 008's cap.

### Consumed — task 007, `scripts/lib/fingerprint.ts`

```ts
export function fingerprint(finding: Finding): string; // 12-char hex sha256; excludes line and severity
export function marker(fp: string): string;            // -> `<!-- lgtm:v1:${fp} -->`
```

Every posted comment body ends with `marker(fingerprint(finding))` (Decision 13). Body-listed findings (overflow, unanchored) carry the same marker; it renders as nothing.

### Produced — `scripts/lib/review-payload.ts` (pure, no I/O)

```ts
export const DISCLOSURE: string; // Decision 16 machine-authorship line
export interface ReviewComment { path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string }
export interface ReviewPayload { event: 'COMMENT' | 'APPROVE'; body: string; comments?: ReviewComment[] }
export interface PayloadResult { payload: ReviewPayload; unanchored: Finding[] }
export class PayloadError extends Error {}
export function buildReviewPayload(aggregate: AggregateOutput, files: FileDiff[]): PayloadResult;
```

`event` is copied from `AggregateOutput.verdict` — no model ever types it (Decision 3). `'REQUEST_CHANGES'` is structurally absent (Decision 2) and a runtime guard throws `PayloadError` on a forged verdict. `comments` is omitted when nothing is anchorable.

### Produced — `scripts/submit-review.ts` CLI (task 012's contract)

- Invocation: `node plugins/lgtm/scripts/submit-review.ts --pr <n> --aggregate <path> --diff <path>` — `--aggregate` is 008's serialized `AggregateOutput` JSON, `--diff` the raw post-exclusion diff from task 005.
- Submission: `gh api --method POST /repos/{owner}/{repo}/pulls/<n>/reviews --input -` with the payload JSON on stdin — `gh pr review` cannot post inline comments (overview entry-state notes); the literal `{owner}`/`{repo}` placeholders are populated by `gh` from the current repository.
- stdout on success: one JSON line `{ "event", "reviewId", "htmlUrl", "inlineCount", "unanchoredCount" }`.
- Exit codes: `0` posted; `1` input/validation failure, nothing POSTed; `2` `gh` exited nonzero (stderr passed through).
- The `gh` boundary is an injectable `GhRunner`; tests never touch the network.

```ts
export interface GhResult { code: number; stdout: string; stderr: string }
export type GhRunner = (args: string[], stdin: string) => Promise<GhResult>;
export const defaultGhRunner: GhRunner;
export function parseCliArgs(argv: string[]): { pr: number; aggregatePath: string; diffPath: string };
export function main(argv: string[], gh?: GhRunner): Promise<number>;
```

## Steps

- [ ] **Step 1: Write the failing test file** — create `plugins/lgtm/tests/review-payload.test.ts` exactly as follows. Marker expectations use the real `fingerprint()`; the diff fixture has two added lines (RIGHT 2 and 3) so anchoring never depends on 004's context-line semantics.

```ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Finding } from '../scripts/lib/types.ts';
import type { AggregateOutput } from '../scripts/aggregate.ts';
import { parseDiff } from '../scripts/lib/hunks.ts';
import { fingerprint, marker } from '../scripts/lib/fingerprint.ts';
import { buildReviewPayload, DISCLOSURE, PayloadError } from '../scripts/lib/review-payload.ts';
import { main, type GhResult, type GhRunner } from '../scripts/submit-review.ts';

const DIFF = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1111111..2222222 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,2 +1,4 @@',
  ' const a = 1;',
  '+const b = 2;',
  '+const c = 3;',
  ' const d = 2;',
  '',
].join('\n');

const files = () => parseDiff(DIFF);

const finding = (over: Partial<Finding> = {}): Finding => ({
  criterion: 'spec',
  severity: 'medium',
  path: 'src/app.ts',
  line: 2,
  side: 'RIGHT',
  message: 'missing `id` in response',
  ...over,
});

const aggregate = (over: Partial<AggregateOutput> = {}): AggregateOutput => ({
  perCriterion: { spec: 92, security: 100, quality: 100, patterns: 100, performance: 100 },
  total: 95.6,
  verdict: 'APPROVE',
  unverified: 0,
  toPost: [],
  overflow: [],
  toResolve: [],
  ...over,
});

test('maps toPost 1:1: order preserved, markers appended, low never re-filtered', () => {
  const f1 = finding();
  const f2 = finding({ line: 3, severity: 'high', criterion: 'security', message: 'missing auth check' });
  const low = finding({ severity: 'low', message: 'nit 008 chose to post' });
  const { payload, unanchored } = buildReviewPayload(aggregate({ verdict: 'COMMENT', toPost: [f2, f1, low] }), files());
  assert.equal(payload.event, 'COMMENT');
  assert.equal(unanchored.length, 0);
  assert.deepEqual(payload.comments?.map((c) => c.line), [3, 2, 2]); // 008's sort untouched
  const first = payload.comments?.[0];
  assert.equal(first?.path, 'src/app.ts');
  assert.equal(first?.side, 'RIGHT');
  assert.ok(first?.body.includes('missing auth check'));
  assert.ok(first?.body.endsWith(marker(fingerprint(f2))));
});

test('unanchorable finding routes to the body; no overflow item is promoted', () => {
  const off = finding({ line: 99 });
  const spare = finding({ line: 3, message: 'overflowed finding' });
  const { payload, unanchored } = buildReviewPayload(
    aggregate({ verdict: 'COMMENT', toPost: [off, finding()], overflow: [spare] }),
    files(),
  );
  assert.deepEqual(unanchored, [off]);
  assert.equal(payload.comments?.length, 1);
  assert.ok(payload.body.includes('could not be anchored'));
  assert.ok(payload.body.includes(marker(fingerprint(off))));
  assert.ok(!payload.comments?.some((c) => c.body.includes('overflowed finding')));
});

test('body opens with the disclosure line (decision 16) and discloses the unverified count', () => {
  const { payload } = buildReviewPayload(aggregate({ verdict: 'COMMENT', unverified: 3 }), files());
  assert.ok(payload.body.startsWith(DISCLOSURE));
  assert.ok(payload.body.includes('3 item(s) unverified'));
});

test('overflow listed in body with markers; section and comments key absent when empty', () => {
  const over = finding({ line: 3, message: 'overflow item' });
  const withOverflow = buildReviewPayload(aggregate({ verdict: 'COMMENT', overflow: [over] }), files());
  assert.ok(withOverflow.payload.body.includes('beyond the inline-comment cap'));
  assert.ok(withOverflow.payload.body.includes(marker(fingerprint(over))));
  const without = buildReviewPayload(aggregate(), files());
  assert.ok(!without.payload.body.includes('beyond the inline-comment cap'));
  assert.ok(!('comments' in without.payload));
});

test('any verdict other than COMMENT/APPROVE throws PayloadError (decisions 2 and 3)', () => {
  const forged = aggregate({ verdict: 'REQUEST_CHANGES' as AggregateOutput['verdict'] });
  assert.throws(() => buildReviewPayload(forged, files()), PayloadError);
});

function writeInputs(agg: AggregateOutput): { aggregatePath: string; diffPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'lgtm-submit-'));
  const aggregatePath = join(dir, 'aggregate.json');
  const diffPath = join(dir, 'pr.diff');
  writeFileSync(aggregatePath, JSON.stringify(agg));
  writeFileSync(diffPath, DIFF);
  return { aggregatePath, diffPath };
}

function ghStub(result: GhResult) {
  const calls: { args: string[]; stdin: string }[] = [];
  const run: GhRunner = async (args, stdin) => {
    calls.push({ args, stdin });
    return result;
  };
  return { run, calls };
}

test('main POSTs one atomic review through the injected gh runner and exits 0', async (t) => {
  const log = t.mock.method(console, 'log');
  const { aggregatePath, diffPath } = writeInputs(aggregate({ verdict: 'COMMENT', toPost: [finding()] }));
  const url = 'https://github.com/o/r/pull/42#pullrequestreview-987';
  const gh = ghStub({ code: 0, stdout: JSON.stringify({ id: 987, html_url: url }), stderr: '' });
  const code = await main(['--pr', '42', '--aggregate', aggregatePath, '--diff', diffPath], gh.run);
  assert.equal(code, 0);
  assert.deepEqual(gh.calls[0].args, ['api', '--method', 'POST', '/repos/{owner}/{repo}/pulls/42/reviews', '--input', '-']);
  const sent = JSON.parse(gh.calls[0].stdin);
  assert.equal(sent.event, 'COMMENT');
  assert.equal(sent.comments.length, 1);
  const printed = JSON.parse(String(log.mock.calls[0].arguments[0]));
  assert.deepEqual(printed, { event: 'COMMENT', reviewId: 987, htmlUrl: url, inlineCount: 1, unanchoredCount: 0 });
});

test('gh failure exits 2 and surfaces stderr', async (t) => {
  const err = t.mock.method(console, 'error');
  const { aggregatePath, diffPath } = writeInputs(aggregate());
  const gh = ghStub({ code: 1, stdout: '', stderr: 'HTTP 422: Unprocessable Entity' });
  assert.equal(await main(['--pr', '7', '--aggregate', aggregatePath, '--diff', diffPath], gh.run), 2);
  assert.ok(String(err.mock.calls[0].arguments[0]).includes('HTTP 422'));
});

test('validation failures exit 1 before gh is ever called', async (t) => {
  t.mock.method(console, 'error');
  const gh = ghStub({ code: 0, stdout: '{}', stderr: '' });
  assert.equal(await main(['--pr', 'abc', '--aggregate', 'x.json', '--diff', 'x.diff'], gh.run), 1);
  assert.equal(await main(['--pr', '5', '--aggregate', '/nonexistent/agg.json', '--diff', '/nonexistent/pr.diff'], gh.run), 1);
  assert.equal(gh.calls.length, 0);
});
```

- [ ] **Step 2: Run `node --test plugins/lgtm/tests/review-payload.test.ts` from the repo root, expect failure on the missing builder** —

```
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/lgtm/scripts/lib/review-payload.ts'
# fail 1
```

- [ ] **Step 3: Implement the pure payload builder** — create `plugins/lgtm/scripts/lib/review-payload.ts`:

```ts
import type { Finding } from './types.ts';
import type { AggregateOutput } from '../aggregate.ts'; // type-only: never executes the CLI module
import { type FileDiff, isCommentable } from './hunks.ts';
import { fingerprint, marker } from './fingerprint.ts';
import { CRITERIA } from './types.ts';

export const DISCLOSURE =
  '**Automated review** — posted by the `lgtm` plugin; the verdict below was computed by script from agent findings, not typed by a human or a model.';

export interface ReviewComment { path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string }
export interface ReviewPayload { event: 'COMMENT' | 'APPROVE'; body: string; comments?: ReviewComment[] }
export interface PayloadResult { payload: ReviewPayload; unanchored: Finding[] }

export class PayloadError extends Error {}

const VALID_EVENTS: ReadonlySet<string> = new Set(['COMMENT', 'APPROVE']);

const findingListItem = (f: Finding): string =>
  `- **${f.severity}** \`${f.path}:${f.line}\` (${f.side}) — ${f.message} ${marker(fingerprint(f))}`;

const commentBody = (f: Finding): string =>
  `**${f.criterion} · ${f.severity}**\n\n${f.message}\n\n${marker(fingerprint(f))}`;

function section(title: string, findings: readonly Finding[]): string {
  if (findings.length === 0) return '';
  return `\n### ${title} (${findings.length})\n\n${findings.map(findingListItem).join('\n')}\n`;
}

function buildSummaryBody(aggregate: AggregateOutput, unanchored: readonly Finding[]): string {
  const rows = CRITERIA.map((c) => `| ${c} | ${aggregate.perCriterion[c]} |`).join('\n');
  const unverifiedNote =
    aggregate.unverified > 0
      ? `\n**${aggregate.unverified} item(s) unverified** — lgtm does not approve what it could not verify.\n`
      : '';
  return [
    DISCLOSURE,
    '',
    `## lgtm — ${aggregate.total}/100 — ${aggregate.verdict}`,
    '',
    '| Criterion | Score |',
    '| --- | --- |',
    rows,
    unverifiedNote,
    section('Findings beyond the inline-comment cap', aggregate.overflow),
    section('Findings that could not be anchored to the diff', unanchored),
  ].join('\n');
}

export function buildReviewPayload(aggregate: AggregateOutput, files: FileDiff[]): PayloadResult {
  if (!VALID_EVENTS.has(aggregate.verdict)) {
    throw new PayloadError(
      `refusing to build a review with verdict ${JSON.stringify(aggregate.verdict)}; only COMMENT and APPROVE exist`,
    );
  }
  const anchored: Finding[] = [];
  const unanchored: Finding[] = [];
  for (const f of aggregate.toPost) {
    (isCommentable(files, f.path, f.line, f.side) ? anchored : unanchored).push(f);
  }
  const comments = anchored.map((f) => ({ path: f.path, line: f.line, side: f.side, body: commentBody(f) }));
  const payload: ReviewPayload = {
    event: aggregate.verdict,
    body: buildSummaryBody(aggregate, unanchored),
    ...(comments.length > 0 ? { comments } : {}),
  };
  return { payload, unanchored };
}
```

- [ ] **Step 4: Run `node --test plugins/lgtm/tests/review-payload.test.ts` again, expect the failure to move to the missing CLI** —

```
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/lgtm/scripts/submit-review.ts'
# fail 1
```

- [ ] **Step 5: Implement the CLI with the injectable gh boundary** — create `plugins/lgtm/scripts/submit-review.ts`:

```ts
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDiff } from './lib/hunks.ts';
import { buildReviewPayload, type ReviewPayload } from './lib/review-payload.ts';
import type { AggregateOutput } from './aggregate.ts'; // type-only: never executes the CLI module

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

export function parseCliArgs(argv: string[]): { pr: number; aggregatePath: string; diffPath: string } {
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

function readAggregate(path: string): AggregateOutput {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as AggregateOutput;
  const bad =
    !Array.isArray(parsed.toPost) || !Array.isArray(parsed.overflow) ||
    typeof parsed.verdict !== 'string' || typeof parsed.total !== 'number' ||
    typeof parsed.unverified !== 'number' || parsed.perCriterion === null ||
    typeof parsed.perCriterion !== 'object';
  if (bad) throw new Error(`${path}: not a serialized AggregateOutput`);
  return parsed;
}

export async function main(argv: string[], gh: GhRunner = defaultGhRunner): Promise<number> {
  let payload: ReviewPayload;
  let pr: number;
  let unanchoredCount: number;
  try {
    const opts = parseCliArgs(argv);
    pr = opts.pr;
    const aggregate = readAggregate(opts.aggregatePath);
    const built = buildReviewPayload(aggregate, parseDiff(readFileSync(opts.diffPath, 'utf8')));
    payload = built.payload;
    unanchoredCount = built.unanchored.length;
  } catch (err) {
    console.error(`submit-review: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
  const res = await gh(
    ['api', '--method', 'POST', `/repos/{owner}/{repo}/pulls/${pr}/reviews`, '--input', '-'],
    JSON.stringify(payload),
  );
  if (res.code !== 0) {
    console.error(`submit-review: gh exited ${res.code}: ${res.stderr.trim()}`);
    return 2;
  }
  const review = JSON.parse(res.stdout) as { id?: number; html_url?: string };
  console.log(JSON.stringify({
    event: payload.event,
    reviewId: review.id ?? null,
    htmlUrl: review.html_url ?? null,
    inlineCount: payload.comments?.length ?? 0,
    unanchoredCount,
  }));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2));
}
```

- [ ] **Step 6: Run `node --test plugins/lgtm/tests/review-payload.test.ts`, expect all green** —

```
# tests 8
# pass 8
# fail 0
```

- [ ] **Step 7: Run `npm run test` to cross-check the whole suite and the coverage gate** — all Newton and lgtm tests pass and the ≥95% gate over `plugins/*/scripts/lib/**` holds: `review-payload.ts` is inside the gate and every branch (forged verdict, empty comments, sections present/absent, unverified note) is exercised above. `submit-review.ts` is entry-point tier (same as `aggregate.ts`), fully tested through the injected `GhRunner`; `defaultGhRunner` is never invoked by tests, so no test touches the network.

- [ ] **Step 8: Hand off for staging** — the orchestrator stages exactly these three files (executors never run git themselves):
  - `plugins/lgtm/scripts/lib/review-payload.ts`
  - `plugins/lgtm/scripts/submit-review.ts`
  - `plugins/lgtm/tests/review-payload.test.ts`
