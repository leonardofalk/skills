---
task: 5
slug: fetch-pr
requires: [3, 4]
status: done
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/exclusions.ts
  - plugins/lgtm/scripts/fetch-pr.ts
  - plugins/lgtm/tests/exclusions.test.ts
  - plugins/lgtm/tests/fetch-pr.test.ts
---

# Task Five — Fetch PR

Read `000-overview.md` first (Decisions 15, 9; "Diff intake policy").
This task fetches everything the rest of the pipeline needs from
GitHub — metadata, diff, and existing review comments — in one
deterministic pass. Nothing downstream re-fetches. It consumes Task
003's `gh` boundary and Task 004's diff parser as-is; it re-implements
neither.

## Interfaces

**Consumed from Task 003, `scripts/lib/gh.ts` (canonical):**

```ts
export interface GhResult { code: number; stdout: string; stderr: string }
export interface GhRunner { run(args: string[]): GhResult }
export class SpawnGhRunner implements GhRunner { constructor(bin?: string); run(args: string[]): GhResult }
```

`GhRunner` is an interface — a type erased by Node's type stripping.
Import it with `import type`, never construct it; tests inject a fake
class implementing it (003's `FakeGhRunner` pattern). `run()` never
throws for a failed command: it returns a non-zero `GhResult.code`.
Every `gh` call in this task is load-bearing, so the error path is
explicit and uniform — the first non-zero code aborts `fetchPr` with
`<label> failed (exit <code>): <stderr>`, which `runFetchPrCli` turns
into exit 1 with the message on stderr. Never reuse `parseGhVersion` /
`parseGhAuthStatus` / `compareVersions` / `GhVersion` / `GhAuthStatus`,
and never import `preflight.ts` (preflight-only, per 003).

**Consumed from Task 004, `scripts/lib/hunks.ts` (canonical):**

```ts
export interface HunkLine { type: LineType; oldLine: number | null; newLine: number | null; text: string }
export interface Hunk { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: HunkLine[] }
export interface FileDiff { path: string; oldPath: string | null; isBinary: boolean; hunks: Hunk[]; sizeBytes: number }
export class HunkParseError extends Error {}
export function parseDiff(diffText: string): FileDiff[];
```

This task performs no hunk parsing of its own. `FileDiff.isBinary`
(git's structural `Binary files ... differ` / `GIT binary patch`
markers) is the caller-supplied `isBinaryDiff` fact `excludedCategory`
takes — no invented binary-extension globs, and the overview's
`gh pr diff --exclude` flag is fictional and stays out.
`FileDiff.sizeBytes` is `Buffer.byteLength` of that file's raw diff
block (004's contract, the same numbers its `diffBytes` reports); the
budget below reads it per candidate. A `HunkParseError` from
`parseDiff` propagates to the CLI's exit-1 path.

**Produced: `scripts/lib/exclusions.ts`** (globs per the overview's
"Diff intake policy", verbatim):

```ts
export type ExclusionCategory =
  | 'lockfile' | 'vendored' | 'build-output' | 'bytecode' | 'generated' | 'snapshot' | 'binary';
export function excludedCategory(path: string, isBinaryDiff: boolean): ExclusionCategory | null;
export function isExcluded(path: string, isBinaryDiff: boolean): boolean;
```

**Produced: `scripts/fetch-pr.ts`** — the JSON shape Tasks 006, 008,
009, 012 consume from this CLI's stdout:

```ts
export type OverflowTier = 'spec' | 'source' | 'test' | 'config';
export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed';
export interface FetchPrFile extends FileDiff { status: FileStatus }
export interface ExcludedFile { path: string; category: ExclusionCategory }
export interface BudgetCandidate { file: FetchPrFile; block: string }

export interface FetchPrResult {
  pr: {
    number: number; title: string; body: string; url: string;
    baseRefName: string; headRefName: string; headRefOid: string;
  };
  files: FetchPrFile[];       // post-exclusion, post-budget, in tier order
  diffText: string;           // byte-identical concatenation of the kept files' raw diff blocks
  excluded: ExcludedFile[];   // disclosed as count + category downstream; never blocks approval
  truncated: string[];        // dropped by the budget; downstream sets unverified, blocking approval
  existingComments: string[]; // raw review-comment bodies, verbatim
}

export const DIFF_BYTE_CAP = 120_000;
export function overflowTier(path: string): OverflowTier;
export function applyBudget(candidates: BudgetCandidate[], capBytes?: number):
  { kept: FetchPrFile[]; diffText: string; truncated: string[] };
export function fetchPr(prNumber: string, gh: GhRunner, capBytes?: number): FetchPrResult;
export function runFetchPrCli(prNumber: string | undefined, gh: GhRunner, capBytes?: number): number;
```

Consumer commitments, locked by test:

- **Task 006 (`SpecInput`)** reads `pr.number`, `pr.body`,
  `pr.headRefOid`, `files[].path`, `files[].status` — these names never
  change; `FetchPrResult` stays structurally assignable to `SpecInput`.
- **Task 008 (`aggregate.ts`)** consumes `existingComments`: the raw
  bodies of the PR's current review comments. 008's `parseMarkers`
  extracts the `<!-- lgtm:v1:… -->` fingerprints — this task ships
  bodies verbatim and never parses markers itself.
- **Tasks 009/012**: Task 012 writes `diffText` to a temp file and
  passes it to `submit-review.ts --diff`; 009's `isCommentable`
  anchoring must parse exactly the text GitHub anchors against, so
  every kept block is byte-identical to what `gh pr diff` emitted
  (004's zero-width `(?=^diff --git )` split loses no bytes).

**Strict overflow order (Decision 15).** Candidates sort by tier —
spec-referenced paths → non-test source → tests → config/docs — then
by path within a tier. Bytes accumulate in that order; the first
candidate that would cross `capBytes` marks the cut, and it plus
everything after it goes to `truncated`. No greedy backfill: a small
config file never survives while a larger, higher-tier file is cut.
`truncated` is data, not failure — exit stays 0; approval is blocked
downstream via `unverified`. `overflowTier` classifies by path
segments, not `matchesGlob`: minimatch's default dot rule makes `**`
refuse dot-led segments like `.newton`, silently mis-tiering real spec
dirs. (`exclusions.ts` keeps `matchesGlob` — its dot dirs are literal
in the patterns, where the rule does not apply.)

**Status derivation.** 004 deliberately exposes no file status, so it
comes from git's structural markers on each raw block: `oldPath !==
null` → `renamed`; `^new file mode ` → `added`; `^deleted file mode `
→ `deleted`; else `modified`. Never derived from hunk arithmetic
(which misreads empty-file adds/deletes).

**`gh` invocations** (all through the injected runner; cwd must be
inside the reviewed repo clone so `gh` resolves `{owner}/{repo}`):

1. `gh pr view <n> --json number,title,body,url,baseRefName,headRefName,headRefOid` — all real fields.
2. `gh pr diff <n>` — no `--patch`: patch format is per-commit with
   mail headers, but anchoring needs the aggregate base..head diff,
   which is the default output.
3. `gh api repos/{owner}/{repo}/pulls/<n>/comments --paginate --slurp`
   — `--paginate` alone emits one JSON array per page back-to-back,
   which `JSON.parse` cannot read; `--slurp` wraps the pages into a
   single array-of-arrays. The entry-state `gh` 2.97.0 supports both.

**CLI contract:** `node plugins/lgtm/scripts/fetch-pr.ts <pr-number>`;
`argv[2]` is the only argument. stdout carries the `FetchPrResult`
JSON document and nothing else (Task 012 captures it to a file for
006/009). Exit 0 even when `excluded`/`truncated` are non-empty (a
truncation notice goes to stderr); exit 1 on missing argv, any
non-zero `GhResult.code`, unexpected `gh` JSON, or `HunkParseError`.

## Steps

- [ ] **Step 1 — RED: write both failing test files**

Create `plugins/lgtm/tests/exclusions.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { excludedCategory, isExcluded } from '../scripts/lib/exclusions.ts';

test('categorises each fixed exclusion glob correctly', () => {
  assert.equal(excludedCategory('package-lock.json', false), 'lockfile');
  assert.equal(excludedCategory('api/go.sum', false), 'lockfile');
  assert.equal(excludedCategory('node_modules/left-pad/index.js', false), 'vendored');
  assert.equal(excludedCategory('services/api/vendor/lib.go', false), 'vendored');
  assert.equal(excludedCategory('dist/bundle.js', false), 'build-output');
  assert.equal(excludedCategory('web/app.min.js', false), 'build-output');
  assert.equal(excludedCategory('__pycache__/mod.cpython-312.pyc', false), 'bytecode');
  assert.equal(excludedCategory('pkg/api.pb.go', false), 'generated');
  assert.equal(excludedCategory('src/__snapshots__/App.test.tsx.snap', false), 'snapshot');
  assert.equal(excludedCategory('img/photo.png', true), 'binary');
});

test('never excludes go.mod, package.json, pyproject.toml, requirements.txt, migrations/, *.svg, or test files', () => {
  const survivors = [
    'go.mod',
    'package.json',
    'pyproject.toml',
    'requirements.txt',
    'migrations/0001_init.sql',
    'assets/icon.svg',
    'plugins/lgtm/tests/fetch-pr.test.ts',
  ];
  for (const path of survivors) {
    assert.equal(excludedCategory(path, false), null, `${path} must never be excluded`);
    assert.equal(isExcluded(path, false), false);
  }
});
```

Create `plugins/lgtm/tests/fetch-pr.test.ts`:

```ts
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
```

- [ ] **Step 2 — run to verify both suites fail**

Run: `node --test plugins/lgtm/tests/exclusions.test.ts plugins/lgtm/tests/fetch-pr.test.ts`
Expected: exit 1 — both suites fail to load with
`Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/lgtm/scripts/lib/exclusions.ts'`
and `... '.../plugins/lgtm/scripts/fetch-pr.ts'`; summary reports
`ℹ fail 2` (`# fail 2` in TAP mode). This is RED.

- [ ] **Step 3 — implement `plugins/lgtm/scripts/lib/exclusions.ts`**

```ts
import { matchesGlob } from 'node:path';

export type ExclusionCategory =
  | 'lockfile' | 'vendored' | 'build-output' | 'bytecode' | 'generated' | 'snapshot' | 'binary';

const EXCLUSION_GLOBS: Record<Exclude<ExclusionCategory, 'binary'>, string[]> = {
  lockfile: [
    '**/package-lock.json', '**/yarn.lock', '**/pnpm-lock.yaml', '**/npm-shrinkwrap.json',
    '**/bun.lockb', '**/go.sum', '**/poetry.lock', '**/Pipfile.lock', '**/uv.lock',
  ],
  vendored: ['**/node_modules/**', '**/vendor/**', '**/.venv/**', '**/venv/**', '**/site-packages/**'],
  'build-output': [
    '**/dist/**', '**/build/**', '**/out/**', '**/.next/**', '**/coverage/**',
    '**/*.min.js', '**/*.min.css', '**/*.map', '**/*.tsbuildinfo',
  ],
  bytecode: ['**/__pycache__/**', '**/*.pyc', '**/.pytest_cache/**', '**/.mypy_cache/**', '**/.ruff_cache/**'],
  generated: [
    '**/*.pb.go', '**/zz_generated*.go', '**/*_generated.go', '**/*_pb2.py', '**/*_pb2_grpc.py',
    '**/*.pb.ts', '**/*.gen.ts', '**/*.generated.ts', '**/generated/**',
  ],
  snapshot: ['**/__snapshots__/**', '**/*.snap'],
};

const CATEGORY_ORDER = Object.keys(EXCLUSION_GLOBS) as Array<Exclude<ExclusionCategory, 'binary'>>;

/** isBinaryDiff comes from 004's FileDiff.isBinary - git's structural marker, not an extension guess. */
export function excludedCategory(path: string, isBinaryDiff: boolean): ExclusionCategory | null {
  if (isBinaryDiff) return 'binary';
  for (const category of CATEGORY_ORDER) {
    if (EXCLUSION_GLOBS[category].some((glob) => matchesGlob(path, glob))) return category;
  }
  return null;
}

export function isExcluded(path: string, isBinaryDiff: boolean): boolean {
  return excludedCategory(path, isBinaryDiff) !== null;
}
```

- [ ] **Step 4 — run to verify the next failure**

Run: `node --test plugins/lgtm/tests/exclusions.test.ts plugins/lgtm/tests/fetch-pr.test.ts`
Expected: exit 1 — the two exclusions tests now pass; the fetch-pr
suite still fails to load, with the error now naming only
`.../plugins/lgtm/scripts/fetch-pr.ts`.

- [ ] **Step 5 — implement `plugins/lgtm/scripts/fetch-pr.ts`**

```ts
import { SpawnGhRunner, type GhRunner } from './lib/gh.ts';
import { parseDiff, type FileDiff } from './lib/hunks.ts';
import { excludedCategory, type ExclusionCategory } from './lib/exclusions.ts';

export type OverflowTier = 'spec' | 'source' | 'test' | 'config';
export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export interface FetchPrFile extends FileDiff { status: FileStatus }
export interface ExcludedFile { path: string; category: ExclusionCategory }
export interface BudgetCandidate { file: FetchPrFile; block: string }

export interface FetchPrResult {
  pr: {
    number: number; title: string; body: string; url: string;
    baseRefName: string; headRefName: string; headRefOid: string;
  };
  files: FetchPrFile[];
  diffText: string;
  excluded: ExcludedFile[];
  truncated: string[];
  existingComments: string[];
}

export const DIFF_BYTE_CAP = 120_000;
const PR_VIEW_FIELDS = 'number,title,body,url,baseRefName,headRefName,headRefOid';
// Same zero-width split as 004's parseDiff: concatenating blocks reconstructs the input byte-for-byte.
const DIFF_BLOCK_SPLIT = /(?=^diff --git )/m;

// Segment sets, not matchesGlob: minimatch's dot rule would make `**` skip `.newton`-style dirs.
const SPEC_DIR_SEGMENTS = new Set(['spec', 'specs', 'rfc', 'rfcs', 'adr', 'adrs', 'design', 'requirements']);
const TEST_DIR_SEGMENTS = new Set(['test', 'tests', '__tests__']);
const SPEC_BASENAME_RE = /^spec(ification)?\.md$/i;
const TEST_BASENAME_RE = /\.(test|spec)\.[^.]+$/i;
const CONFIG_BASENAME_RE = /\.(json|ya?ml|toml|mdx?)$/i;
const TIER_RANK: Record<OverflowTier, number> = { spec: 0, source: 1, test: 2, config: 3 };

export function overflowTier(path: string): OverflowTier {
  const segments = path.split('/');
  const basename = segments[segments.length - 1];
  const dirs = segments.slice(0, -1).map((d) => d.toLowerCase());
  if (dirs.some((d) => SPEC_DIR_SEGMENTS.has(d)) || SPEC_BASENAME_RE.test(basename)) return 'spec';
  if (dirs.some((d) => TEST_DIR_SEGMENTS.has(d)) || TEST_BASENAME_RE.test(basename)) return 'test';
  if (segments[0] === '.github' || CONFIG_BASENAME_RE.test(basename)) return 'config';
  return 'source';
}

/**
 * Strict drop order (overview Decision 15): sort by tier then path, accumulate
 * file.sizeBytes (004's per-block byte count; block is carried only to rebuild
 * diffText), and cut at the first candidate that would cross the cap - it and
 * everything after it is truncated. No greedy backfill.
 */
export function applyBudget(
  candidates: BudgetCandidate[],
  capBytes: number = DIFF_BYTE_CAP,
): { kept: FetchPrFile[]; diffText: string; truncated: string[] } {
  const ordered = [...candidates].sort(
    (a, b) =>
      TIER_RANK[overflowTier(a.file.path)] - TIER_RANK[overflowTier(b.file.path)] ||
      a.file.path.localeCompare(b.file.path),
  );
  let total = 0;
  let cut = ordered.length;
  for (let i = 0; i < ordered.length; i += 1) {
    if (total + ordered[i].file.sizeBytes > capBytes) {
      cut = i;
      break;
    }
    total += ordered[i].file.sizeBytes;
  }
  const kept = ordered.slice(0, cut);
  return {
    kept: kept.map((c) => c.file),
    diffText: kept.map((c) => c.block).join(''),
    truncated: ordered.slice(cut).map((c) => c.file.path),
  };
}

function ghOrThrow(gh: GhRunner, args: string[], label: string): string {
  const result = gh.run(args);
  if (result.code !== 0) {
    throw new Error(`${label} failed (exit ${result.code}): ${result.stderr.trim()}`);
  }
  return result.stdout;
}

function parseCommentBodies(slurpedJson: string): string[] {
  const pages: unknown = JSON.parse(slurpedJson);
  if (!Array.isArray(pages)) throw new Error('gh api pulls comments returned non-array JSON');
  const bodies: string[] = [];
  for (const comment of pages.flat()) {
    const body = (comment as { body?: unknown }).body;
    if (typeof body === 'string') bodies.push(body);
  }
  return bodies;
}

/** Status from git's structural markers - never from hunk arithmetic. */
function fileStatus(block: string, parsed: FileDiff): FileStatus {
  if (parsed.oldPath !== null) return 'renamed';
  if (/^new file mode /m.test(block)) return 'added';
  if (/^deleted file mode /m.test(block)) return 'deleted';
  return 'modified';
}

export function fetchPr(prNumber: string, gh: GhRunner, capBytes: number = DIFF_BYTE_CAP): FetchPrResult {
  const prJson = ghOrThrow(gh, ['pr', 'view', prNumber, '--json', PR_VIEW_FIELDS], 'gh pr view');
  const pr = JSON.parse(prJson) as FetchPrResult['pr'];
  if (typeof pr?.number !== 'number' || typeof pr?.headRefOid !== 'string') {
    throw new Error('gh pr view returned unexpected JSON (missing number/headRefOid)');
  }
  const raw = ghOrThrow(gh, ['pr', 'diff', prNumber], 'gh pr diff');
  const commentsJson = ghOrThrow(
    gh,
    ['api', `repos/{owner}/{repo}/pulls/${prNumber}/comments`, '--paginate', '--slurp'],
    'gh api pulls comments',
  );
  const existingComments = parseCommentBodies(commentsJson);

  const blocks = raw.split(DIFF_BLOCK_SPLIT).filter((b) => b.startsWith('diff --git '));
  const parsedFiles = parseDiff(raw);
  if (blocks.length !== parsedFiles.length) {
    throw new Error(`internal: ${blocks.length} raw diff blocks but ${parsedFiles.length} parsed files`);
  }

  const excluded: ExcludedFile[] = [];
  const candidates: BudgetCandidate[] = [];
  for (let i = 0; i < parsedFiles.length; i += 1) {
    const parsed = parsedFiles[i];
    const category = excludedCategory(parsed.path, parsed.isBinary);
    if (category !== null) {
      excluded.push({ path: parsed.path, category });
      continue;
    }
    candidates.push({ file: { ...parsed, status: fileStatus(blocks[i], parsed) }, block: blocks[i] });
  }

  const { kept, diffText, truncated } = applyBudget(candidates, capBytes);
  return {
    pr,
    files: kept,
    diffText,
    excluded: [...excluded].sort((a, b) => a.path.localeCompare(b.path)),
    truncated,
    existingComments,
  };
}

export function runFetchPrCli(
  prNumber: string | undefined,
  gh: GhRunner,
  capBytes: number = DIFF_BYTE_CAP,
): number {
  if (prNumber === undefined || prNumber.trim() === '') {
    process.stderr.write('usage: node scripts/fetch-pr.ts <pr-number>\n');
    return 1;
  }
  try {
    const result = fetchPr(prNumber, gh, capBytes);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.truncated.length > 0) {
      process.stderr.write(
        `fetch-pr: ${result.truncated.length} file(s) dropped by the ${capBytes}-byte post-exclusion diff budget; downstream marks them unverified, which blocks approval.\n`,
      );
    }
    return 0;
  } catch (error) {
    process.stderr.write(`fetch-pr: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (import.meta.main) process.exit(runFetchPrCli(process.argv[2], new SpawnGhRunner()));
```

- [ ] **Step 6 — GREEN: run to verify all tests pass**

Run: `node --test plugins/lgtm/tests/exclusions.test.ts plugins/lgtm/tests/fetch-pr.test.ts`
Expected: exit 0 — `ℹ tests 11`, `ℹ pass 11`, `ℹ fail 0`
(`# tests 11` / `# pass 11` / `# fail 0` in TAP mode).

- [ ] **Step 7 — coverage scoped to this task's own files**

Sibling wave-3 tasks (008, 010) are writing other `scripts/lib/**`
files concurrently, and 003/004's files must not be pulled into this
task's gate, so include only the two files this task creates:

```bash
node --test --experimental-test-coverage \
  --test-coverage-include='plugins/lgtm/scripts/lib/exclusions.ts' \
  --test-coverage-include='plugins/lgtm/scripts/fetch-pr.ts' \
  --test-coverage-lines=95 --test-coverage-functions=95 \
  plugins/lgtm/tests/exclusions.test.ts plugins/lgtm/tests/fetch-pr.test.ts
```

Expected: exit 0 — same `ℹ pass 11` summary, then a coverage table with
`exclusions.ts` at 100.00% lines/functions and `fetch-pr.ts` above the
95/95 gate at 100.00% functions (the only uncovered lines are the
defensive block-count invariant throw).

- [ ] **Step 8 — final cross-check and hand off**

Smoke the argv contract without touching the network (the usage branch
returns before any `gh` call):

```bash
node plugins/lgtm/scripts/fetch-pr.ts; echo "exit=$?"
```

Expected output:

```
usage: node scripts/fetch-pr.ts <pr-number>
exit=1
```

The repo-wide `npm run validate` + `npm run test` gate runs at plan
completion via the `after_work` hook in `000-overview.md`; running it
mid-wave here could false-fail on sibling tasks' in-progress files.

This task's executor does not run git commands. Once the smoke test
above passes and Step 7's coverage gate is green, the orchestrator
stages exactly the files listed in this task's frontmatter:

- `plugins/lgtm/scripts/lib/exclusions.ts`
- `plugins/lgtm/scripts/fetch-pr.ts`
- `plugins/lgtm/tests/exclusions.test.ts`
- `plugins/lgtm/tests/fetch-pr.test.ts`
