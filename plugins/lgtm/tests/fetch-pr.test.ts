import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GhResult, GhRunner } from '../scripts/lib/gh.ts';
import { isCommentable, parseDiff } from '../scripts/lib/hunks.ts';
import {
  DIFF_BYTE_CAP, applyBudget, fetchPr, overflowTier, runFetchPrCli, type FetchPrFile,
} from '../scripts/fetch-pr.ts';

const PR_VIEW_JSON = JSON.stringify({
  number: 42, title: 'Add widget', body: 'See specs/feature.md.', url: 'https://github.com/acme/widgets/pull/42',
  baseRefName: 'main', headRefName: 'feature/x', headRefOid: 'deadbeef',
});

const RAW_DIFF = `diff --git a/package-lock.json b/package-lock.json
index 111..222 100644
--- a/package-lock.json
+++ b/package-lock.json
@@ -1 +1 @@
-old
+new
diff --git a/src/new-file.ts b/src/new-file.ts
new file mode 100644
index 000..333
--- /dev/null
+++ b/src/new-file.ts
@@ -0,0 +1,2 @@
+export const a = 1;
+export const b = 2;
diff --git a/src/old-file.ts b/src/old-file.ts
deleted file mode 100644
index 444..000
--- a/src/old-file.ts
+++ /dev/null
@@ -1 +0,0 @@
-export const c = 3;
diff --git a/src/from.ts b/src/to.ts
similarity index 90%
rename from src/from.ts
rename to src/to.ts
index 555..666 100644
--- a/src/from.ts
+++ b/src/to.ts
@@ -1 +1,2 @@
 export const d = 4;
+export const e = 5;
diff --git a/assets/logo.png b/assets/logo.png
index 777..888 100644
Binary files a/assets/logo.png and b/assets/logo.png differ
diff --git a/README.md b/README.md
index 999..aaa 100644
--- a/README.md
+++ b/README.md
@@ -1 +1 @@
-old readme
+new readme
`;

const MARKER_COMMENT = '<!-- lgtm:v1:0c9d2f -->\n**security/high** hardcoded token';
const REVIEW_COMMENTS_SLURPED = JSON.stringify([
  [{ id: 1, body: MARKER_COMMENT }, { id: 2, body: 'human reply, no marker' }],
]);
const COMMENTS_ENDPOINT = 'repos/{owner}/{repo}/pulls/42/comments';

const ok = (stdout: string): GhResult => ({ code: 0, stdout, stderr: '' });

class FakeGhRunner implements GhRunner {
  readonly calls: string[][] = [];
  private readonly respond: (args: string[]) => GhResult;
  constructor(respond: (args: string[]) => GhResult) {
    this.respond = respond;
  }
  run(args: string[]): GhResult {
    this.calls.push(args);
    return this.respond(args);
  }
}

const happyRoutes = (args: string[]): GhResult => {
  if (args[0] === 'pr' && args[1] === 'view') return ok(PR_VIEW_JSON);
  if (args[0] === 'pr' && args[1] === 'diff') return ok(RAW_DIFF);
  if (args[0] === 'api' && args[1] === COMMENTS_ENDPOINT) return ok(REVIEW_COMMENTS_SLURPED);
  return { code: 1, stdout: '', stderr: `unexpected gh invocation: ${args.join(' ')}` };
};

function captureRun(fn: () => number): { code: number; stdout: string; stderr: string } {
  let out = '';
  let err = '';
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  process.stdout.write = ((chunk: string) => { out += chunk; return true; }) as typeof origOut;
  process.stderr.write = ((chunk: string) => { err += chunk; return true; }) as typeof origErr;
  try {
    return { code: fn(), stdout: out, stderr: err };
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }
}

test('fetchPr returns metadata, kept files with status, exclusions, and raw comment bodies', () => {
  const gh = new FakeGhRunner(happyRoutes);
  const result = fetchPr('42', gh);

  assert.equal(result.pr.number, 42);
  assert.equal(result.pr.headRefOid, 'deadbeef');
  assert.deepEqual(
    result.files.map((f) => [f.path, f.status]),
    [
      ['src/new-file.ts', 'added'],
      ['src/old-file.ts', 'deleted'],
      ['src/to.ts', 'renamed'],
      ['README.md', 'modified'],
    ],
  );
  const renamed = result.files.find((f) => f.path === 'src/to.ts');
  assert.ok(renamed);
  assert.equal(renamed.oldPath, 'src/from.ts');
  assert.deepEqual(
    renamed.hunks[0].lines.map((l) => [l.type, l.oldLine, l.newLine]),
    [['context', 1, 1], ['add', null, 2]],
  );
  assert.deepEqual(result.excluded, [
    { path: 'assets/logo.png', category: 'binary' },
    { path: 'package-lock.json', category: 'lockfile' },
  ]);
  assert.deepEqual(result.truncated, []);
  assert.deepEqual(result.existingComments, [MARKER_COMMENT, 'human reply, no marker']);
  assert.deepEqual(
    gh.calls.find((c) => c[0] === 'api'),
    ['api', COMMENTS_ENDPOINT, '--paginate', '--slurp'],
  );
});

test('diffText is the byte-identical concatenation of kept blocks and re-parses to the same anchors', () => {
  const gh = new FakeGhRunner(happyRoutes);
  const result = fetchPr('42', gh);

  // Block order in RAW_DIFF: 0 lockfile, 1 new-file, 2 old-file, 3 rename, 4 binary, 5 README.
  const blocks = RAW_DIFF.split(/(?=^diff --git )/m);
  assert.equal(result.diffText, blocks[1] + blocks[2] + blocks[3] + blocks[5]);

  const reparsed = parseDiff(result.diffText);
  assert.deepEqual(reparsed.map((f) => f.path), result.files.map((f) => f.path));
  assert.equal(isCommentable(reparsed, 'src/to.ts', 2, 'RIGHT'), true);
  assert.equal(isCommentable(reparsed, 'package-lock.json', 1, 'RIGHT'), false);
});

const fileOf = (path: string, sizeBytes: number): FetchPrFile => ({
  path, oldPath: null, isBinary: false, hunks: [], sizeBytes, status: 'modified',
});

test('applyBudget cuts everything from the first overflow on - no greedy backfill', () => {
  assert.equal(DIFF_BYTE_CAP, 120_000);
  const { kept, diffText, truncated } = applyBudget(
    [
      { file: fileOf('README.md', 30), block: 'C' },
      { file: fileOf('src/app.ts', 60), block: 'B' },
      { file: fileOf('docs/specs/plan.md', 40), block: 'A' },
    ],
    90,
  );
  // spec (40) fits; source (60) overflows at 100 > 90; config (30) would fit under
  // a greedy fill but must be cut too - strict order means no backfill.
  assert.deepEqual(kept.map((f) => f.path), ['docs/specs/plan.md']);
  assert.equal(diffText, 'A');
  assert.deepEqual(truncated, ['src/app.ts', 'README.md']);
});

test('overflowTier classifies spec, test, config, and source paths, dot dirs included', () => {
  assert.equal(overflowTier('.newton/specs/2026-08-01-x/000-overview.md'), 'spec');
  assert.equal(overflowTier('docs/rfcs/001-auth.md'), 'spec');
  assert.equal(overflowTier('SPEC.md'), 'spec');
  assert.equal(overflowTier('plugins/lgtm/tests/fetch-pr.test.ts'), 'test');
  assert.equal(overflowTier('src/app.spec.ts'), 'test');
  assert.equal(overflowTier('README.md'), 'config');
  assert.equal(overflowTier('.github/workflows/ci.yml'), 'config');
  assert.equal(overflowTier('src/app.ts'), 'source');
});

test('runFetchPrCli prints the result JSON to stdout and returns 0', () => {
  const gh = new FakeGhRunner(happyRoutes);
  const { code, stdout, stderr } = captureRun(() => runFetchPrCli('42', gh));
  assert.equal(code, 0);
  assert.equal(stderr, '');
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.pr.number, 42);
  assert.equal(parsed.existingComments.length, 2);
});

test('runFetchPrCli keeps exit 0 on truncation and reports the drop on stderr', () => {
  const gh = new FakeGhRunner(happyRoutes);
  const { code, stdout, stderr } = captureRun(() => runFetchPrCli('42', gh, 10));
  assert.equal(code, 0);
  const parsed = JSON.parse(stdout);
  assert.deepEqual(parsed.files, []);
  assert.equal(parsed.truncated.length, 4);
  assert.match(stderr, /4 file\(s\) dropped by the 10-byte/);
});

test('runFetchPrCli returns 1 with the gh stderr when a gh call fails, and on unexpected JSON', () => {
  const failing = new FakeGhRunner(() => ({ code: 1, stdout: '', stderr: 'HTTP 404: Not Found' }));
  const first = captureRun(() => runFetchPrCli('42', failing));
  assert.equal(first.code, 1);
  assert.equal(first.stdout, '');
  assert.equal(first.stderr, 'fetch-pr: gh pr view failed (exit 1): HTTP 404: Not Found\n');

  const badJson = new FakeGhRunner((args) => (args[1] === 'view' ? ok('{}') : ok('')));
  const second = captureRun(() => runFetchPrCli('42', badJson));
  assert.equal(second.code, 1);
  assert.match(second.stderr, /unexpected JSON/);
});

const UNRESOLVABLE_DIFF = [
  'diff --git a/weird b/different',
  'index 000..111 100644',
  '--- a/weird',
  '+++ b/different',
  '@@ -1 +1 @@',
  '-old',
  '+new',
  '',
].join('\n');

test('runFetchPrCli returns 1 when the diff cannot be parsed', () => {
  const gh = new FakeGhRunner((args) => {
    if (args[0] === 'pr' && args[1] === 'view') return ok(PR_VIEW_JSON);
    if (args[0] === 'pr' && args[1] === 'diff') return ok(UNRESOLVABLE_DIFF);
    return ok(REVIEW_COMMENTS_SLURPED);
  });
  const { code, stderr } = captureRun(() => runFetchPrCli('42', gh));
  assert.equal(code, 1);
  assert.match(stderr, /^fetch-pr: could not resolve file path/);
});

test('runFetchPrCli rejects a missing pr-number with usage on stderr', () => {
  const gh = new FakeGhRunner(() => { throw new Error('gh must not be invoked'); });
  const { code, stdout, stderr } = captureRun(() => runFetchPrCli(undefined, gh));
  assert.equal(code, 1);
  assert.equal(stdout, '');
  assert.equal(stderr, 'usage: node scripts/fetch-pr.ts <pr-number>\n');
});
