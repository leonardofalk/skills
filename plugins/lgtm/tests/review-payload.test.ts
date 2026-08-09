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
