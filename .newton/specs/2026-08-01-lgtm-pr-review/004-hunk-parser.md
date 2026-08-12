---
task: 4
slug: hunk-parser
requires: [2]
status: done
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/hunks.ts
  - plugins/lgtm/tests/hunks.test.ts
---

# Task Four — Hunk Parser

Read `000-overview.md` first. Requires: Task 002 (plugin-scaffold) — needs `plugins/lgtm/package.json` with `"type": "module"` so Node's TypeScript type stripping can run `node --test` against files under `plugins/lgtm/`.

## Interfaces

This task is pure, dependency-free unified-diff parsing: no `gh` calls, no network, no filesystem access. Two later tasks depend directly on what it exports:

- **Task 009 (`submit-review.ts`)** must call `isCommentable` before adding any entry to the `comments[]` array of `POST /repos/{owner}/{repo}/pulls/{n}/reviews`. That endpoint has no partial-success mode: one comment anchored to a line outside the diff fails the *entire* review with a 422, discarding every other comment along with it. `isCommentable` is the guard that keeps that call atomic.
- **Task 005 (`fetch-pr.ts`)** calls `diffBytes` after applying its exclusion globs, to measure the post-exclusion diff against the 120 KB cap (overview Decision 15) and to decide, in priority order, which files to drop when the cap is exceeded.

Exported surface:

```ts
export type LineType = 'context' | 'add' | 'del';
export interface HunkLine { type: LineType; oldLine: number | null; newLine: number | null; text: string }
export interface Hunk { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: HunkLine[] }
export interface FileDiff { path: string; oldPath: string | null; isBinary: boolean; hunks: Hunk[]; sizeBytes: number }
export class HunkParseError extends Error {}

export function parseDiff(diffText: string): FileDiff[];
export function isCommentable(files: FileDiff[], path: string, line: number, side: 'LEFT' | 'RIGHT'): boolean;
export function diffBytes(files: FileDiff[]): Map<string, number>;
```

Three decisions made beyond the terse brief, stated explicitly so they can be reviewed:

1. **`sizeBytes`, not raw block text.** `FileDiff` stores the UTF-8 byte length of its own diff block (`Buffer.byteLength(raw)`), not the block text itself. This mirrors the existing `PlanTask.sizeBytes` field in `plugins/newton/scripts/lib/plan.ts:241` (`Buffer.byteLength(content)`, no explicit encoding argument), keeps every `FileDiff` small regardless of the diff's size, and gives `diffBytes` a trivial, allocation-free body.
2. **Two-phase parse.** `parseDiff` first splits `diffText` on a zero-width lookahead placed before every line that starts with `diff --git ` (`diffText.split(/(?=^diff --git )/m)`), then parses each resulting block independently. Splitting on a zero-width match — rather than slicing a shared, pre-split line array — guarantees that concatenating the blocks reconstructs the original text exactly: no byte is dropped or double-counted at a file boundary. That exactness is required for `diffBytes` values to sum correctly across files.
3. **Path resolution is intentionally narrow.** The path comes from a backreference regex, `/^diff --git a\/(.+) b\/\1$/`, which matches only when the two header halves are byte-identical — true for every file that was not renamed, because git always repeats the same relative path on both sides of a non-rename `diff --git` line. Renames are resolved instead from the unambiguous `rename from` / `rename to` lines, never from the header. **Explicitly out of scope for v1:** filenames containing the literal substring `" b/"`, and quoted/escaped paths (spaces are fine and covered by a test; tabs, quotes, backslashes, or non-ASCII bytes under git's default `core.quotePath` are not). Either case raises `HunkParseError` rather than silently returning a wrong path.

## Steps

- [ ] **Step 1 — RED: write the failing test file**

Create `plugins/lgtm/tests/hunks.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDiff, isCommentable, diffBytes, HunkParseError } from '../scripts/lib/hunks.ts';

const MODIFIED = [
  'diff --git a/src/greet.ts b/src/greet.ts',
  'index 1111111..2222222 100644',
  '--- a/src/greet.ts',
  '+++ b/src/greet.ts',
  '@@ -1,3 +1,4 @@',
  ' export function greet(name: string): string {',
  '-  return `hi ${name}`;',
  '+  return `hello ${name}`;',
  '+  // greeting',
  ' }',
  '',
].join('\n');

const NEW_FILE = [
  'diff --git a/src/new-file.ts b/src/new-file.ts',
  'new file mode 100644',
  'index 0000000..3333333',
  '--- /dev/null',
  '+++ b/src/new-file.ts',
  '@@ -0,0 +1,2 @@',
  '+export const answer = 42;',
  '+export const unit = "ts";',
  '',
].join('\n');

const DELETED_FILE = [
  'diff --git a/src/old-file.ts b/src/old-file.ts',
  'deleted file mode 100644',
  'index 4444444..0000000',
  '--- a/src/old-file.ts',
  '+++ /dev/null',
  '@@ -1,2 +0,0 @@',
  '-export const legacy = true;',
  '-export const version = 1;',
  '',
].join('\n');

const RENAMED_MODIFIED = [
  'diff --git a/src/old-name.ts b/src/new-name.ts',
  'similarity index 90%',
  'rename from src/old-name.ts',
  'rename to src/new-name.ts',
  'index 5555555..6666666 100644',
  '--- a/src/old-name.ts',
  '+++ b/src/new-name.ts',
  '@@ -1,2 +1,2 @@',
  ' export const shared = 1;',
  '-export const removed = 2;',
  '+export const added = 2;',
  '',
].join('\n');

const PURE_RENAME = [
  'diff --git a/README.md b/docs/README.md',
  'similarity index 100%',
  'rename from README.md',
  'rename to docs/README.md',
  '',
].join('\n');

const BINARY_DIFFERS = [
  'diff --git a/assets/logo.png b/assets/logo.png',
  'index 7777777..8888888 100644',
  'Binary files a/assets/logo.png and b/assets/logo.png differ',
  '',
].join('\n');

const BINARY_PATCH = [
  'diff --git a/assets/icon.ico b/assets/icon.ico',
  'new file mode 100644',
  'index 0000000..9999999',
  'GIT binary patch',
  'literal 42',
  'Qc$@)M000O8f&c(t000000000000',
  '',
].join('\n');

const ONE_LINE_HUNK = [
  'diff --git a/VERSION b/VERSION',
  'index aaaaaaa..bbbbbbb 100644',
  '--- a/VERSION',
  '+++ b/VERSION',
  '@@ -1 +1 @@',
  '-1.0.0',
  '+1.0.1',
  '',
].join('\n');

const MIXED_OLD_OMITTED = [
  'diff --git a/mix1.ts b/mix1.ts',
  'index 000..111 100644',
  '--- a/mix1.ts',
  '+++ b/mix1.ts',
  '@@ -5 +5,3 @@',
  ' ctx',
  '+add1',
  '+add2',
  '',
].join('\n');

const MIXED_NEW_OMITTED = [
  'diff --git a/mix2.ts b/mix2.ts',
  'index 222..333 100644',
  '--- a/mix2.ts',
  '+++ b/mix2.ts',
  '@@ -5,3 +5 @@',
  ' ctx',
  '-del1',
  '-del2',
  '',
].join('\n');

const MULTI_HUNK = [
  'diff --git a/src/multi.ts b/src/multi.ts',
  'index cccccc..dddddd 100644',
  '--- a/src/multi.ts',
  '+++ b/src/multi.ts',
  '@@ -1,2 +1,2 @@',
  '-const a = 1;',
  '+const a = 2;',
  ' const b = 2;',
  '@@ -10,2 +10,3 @@',
  ' const z = 26;',
  '+const extra = 27;',
  ' const end = true;',
  '',
].join('\n');

const NO_NEWLINE_MARKER = [
  'diff --git a/src/eof.ts b/src/eof.ts',
  'index eeeeee..ffffff 100644',
  '--- a/src/eof.ts',
  '+++ b/src/eof.ts',
  '@@ -1 +1 @@',
  '-const x = 1;',
  '\\ No newline at end of file',
  '+const x = 2;',
  '\\ No newline at end of file',
  '',
].join('\n');

const MALFORMED_HUNK_HEADER = [
  'diff --git a/broken.ts b/broken.ts',
  'index 000..111 100644',
  '--- a/broken.ts',
  '+++ b/broken.ts',
  '@@ nonsense @@',
  ' context line',
  '',
].join('\n');

const UNRESOLVABLE_PATH = [
  'diff --git a/weird b/different',
  'index 000..111 100644',
  '--- a/weird',
  '+++ b/different',
  '@@ -1 +1 @@',
  '-old',
  '+new',
  '',
].join('\n');

const SPACE_IN_PATH = [
  'diff --git a/my file.ts b/my file.ts',
  'index 000..111 100644',
  '--- a/my file.ts',
  '+++ b/my file.ts',
  '@@ -1 +1 @@',
  '-old',
  '+new',
  '',
].join('\n');

test('parses a modified file, numbering context/add/del lines per side', () => {
  const [file] = parseDiff(MODIFIED);
  assert.equal(file.path, 'src/greet.ts');
  assert.equal(file.oldPath, null);
  assert.equal(file.isBinary, false);
  assert.equal(file.hunks.length, 1);
  const [hunk] = file.hunks;
  assert.deepEqual([hunk.oldStart, hunk.oldLines, hunk.newStart, hunk.newLines], [1, 3, 1, 4]);
  assert.deepEqual(
    hunk.lines.map((l) => [l.type, l.oldLine, l.newLine]),
    [
      ['context', 1, 1],
      ['del', 2, null],
      ['add', null, 2],
      ['add', null, 3],
      ['context', 3, 4],
    ],
  );
});

test('isCommentable is true only for lines the hunk actually carries, per side', () => {
  const files = parseDiff(MODIFIED);
  assert.equal(isCommentable(files, 'src/greet.ts', 1, 'RIGHT'), true);
  assert.equal(isCommentable(files, 'src/greet.ts', 3, 'RIGHT'), true);
  assert.equal(isCommentable(files, 'src/greet.ts', 5, 'RIGHT'), false);
  assert.equal(isCommentable(files, 'src/greet.ts', 2, 'LEFT'), true);
  assert.equal(isCommentable(files, 'src/greet.ts', 4, 'LEFT'), false);
  assert.equal(isCommentable(files, 'src/missing.ts', 1, 'RIGHT'), false);
});

test('new files anchor only on RIGHT, deleted files only on LEFT', () => {
  const [added] = parseDiff(NEW_FILE);
  assert.equal(added.path, 'src/new-file.ts');
  assert.deepEqual([added.hunks[0].oldStart, added.hunks[0].oldLines], [0, 0]);
  assert.equal(isCommentable([added], 'src/new-file.ts', 1, 'RIGHT'), true);
  assert.equal(isCommentable([added], 'src/new-file.ts', 1, 'LEFT'), false);

  const [deleted] = parseDiff(DELETED_FILE);
  assert.equal(deleted.path, 'src/old-file.ts');
  assert.deepEqual([deleted.hunks[0].newStart, deleted.hunks[0].newLines], [0, 0]);
  assert.equal(isCommentable([deleted], 'src/old-file.ts', 1, 'LEFT'), true);
  assert.equal(isCommentable([deleted], 'src/old-file.ts', 1, 'RIGHT'), false);
});

test('a rename with content changes anchors under the new path, not the old one', () => {
  const [file] = parseDiff(RENAMED_MODIFIED);
  assert.equal(file.path, 'src/new-name.ts');
  assert.equal(file.oldPath, 'src/old-name.ts');
  assert.equal(isCommentable([file], 'src/new-name.ts', 2, 'RIGHT'), true);
  assert.equal(isCommentable([file], 'src/old-name.ts', 2, 'RIGHT'), false);
});

test('a pure rename with no content change carries no hunks', () => {
  const [file] = parseDiff(PURE_RENAME);
  assert.equal(file.path, 'docs/README.md');
  assert.equal(file.oldPath, 'README.md');
  assert.deepEqual(file.hunks, []);
});

test('binary files are flagged and never commentable, in both binary diff formats', () => {
  const [differs] = parseDiff(BINARY_DIFFERS);
  assert.equal(differs.path, 'assets/logo.png');
  assert.equal(differs.isBinary, true);
  assert.deepEqual(differs.hunks, []);

  const [patch] = parseDiff(BINARY_PATCH);
  assert.equal(patch.path, 'assets/icon.ico');
  assert.equal(patch.isBinary, true);
  assert.equal(isCommentable([differs, patch], 'assets/logo.png', 1, 'RIGHT'), false);
});

test('hunk header counts default to 1 in every omitted combination', () => {
  const [oneLine] = parseDiff(ONE_LINE_HUNK);
  assert.deepEqual([oneLine.hunks[0].oldLines, oneLine.hunks[0].newLines], [1, 1]);
  const [oldOmitted] = parseDiff(MIXED_OLD_OMITTED);
  assert.deepEqual([oldOmitted.hunks[0].oldLines, oldOmitted.hunks[0].newLines], [1, 3]);
  const [newOmitted] = parseDiff(MIXED_NEW_OMITTED);
  assert.deepEqual([newOmitted.hunks[0].oldLines, newOmitted.hunks[0].newLines], [3, 1]);
});

test('multiple hunks in one file reset old/new cursors independently', () => {
  const [file] = parseDiff(MULTI_HUNK);
  assert.equal(file.hunks.length, 2);
  assert.deepEqual(
    file.hunks[1].lines.map((l) => [l.type, l.oldLine, l.newLine]),
    [
      ['context', 10, 10],
      ['add', null, 11],
      ['context', 11, 12],
    ],
  );
});

test('"\\ No newline at end of file" markers are not counted as content lines', () => {
  const [file] = parseDiff(NO_NEWLINE_MARKER);
  assert.equal(file.hunks[0].lines.length, 2);
  assert.deepEqual(file.hunks[0].lines.map((l) => l.type), ['del', 'add']);
});

test('throws HunkParseError on a malformed hunk header', () => {
  assert.throws(() => parseDiff(MALFORMED_HUNK_HEADER), /malformed hunk header/);
});

test('throws HunkParseError when a file path cannot be resolved', () => {
  assert.throws(() => parseDiff(UNRESOLVABLE_PATH), HunkParseError);
});

test('paths containing spaces resolve via the diff --git backreference', () => {
  const [file] = parseDiff(SPACE_IN_PATH);
  assert.equal(file.path, 'my file.ts');
});

test('diffBytes reports exact per-file byte sizes that sum to the whole diff', () => {
  const combined = NEW_FILE + DELETED_FILE;
  const files = parseDiff(combined);
  const sizes = diffBytes(files);
  assert.equal(sizes.get('src/new-file.ts'), Buffer.byteLength(NEW_FILE));
  assert.equal(sizes.get('src/old-file.ts'), Buffer.byteLength(DELETED_FILE));
  assert.equal([...sizes.values()].reduce((a, b) => a + b, 0), Buffer.byteLength(combined));
  assert.equal(diffBytes([]).size, 0);
});

test('empty or whitespace-only input parses to an empty file list', () => {
  assert.deepEqual(parseDiff(''), []);
  assert.deepEqual(parseDiff('   \n'), []);
});
```

Run it:

```bash
node --test plugins/lgtm/tests/hunks.test.ts
```

Expected output: the process exits non-zero and node reports the whole file failed to load with `Cannot find module '.../plugins/lgtm/scripts/lib/hunks.ts'` (`ERR_MODULE_NOT_FOUND`), since `hunks.ts` does not exist yet and none of the test bodies can run. This is RED.

- [ ] **Step 2 — GREEN: implement the parser**

Create `plugins/lgtm/scripts/lib/hunks.ts`:

```ts
export type LineType = 'context' | 'add' | 'del';

export interface HunkLine {
  type: LineType;
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: HunkLine[];
}

export interface FileDiff {
  path: string;
  oldPath: string | null;
  isBinary: boolean;
  hunks: Hunk[];
  sizeBytes: number;
}

export class HunkParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HunkParseError';
  }
}

// Matches non-renamed files only: the a/<path> and b/<path> halves are byte-identical,
// so a backreference resolves the split without guessing where "a/" ends and "b/" begins.
const GIT_HEADER_RE = /^diff --git a\/(.+) b\/\1$/;
const RENAME_FROM_RE = /^rename from (.+)$/;
const RENAME_TO_RE = /^rename to (.+)$/;
const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseDiff(diffText: string): FileDiff[] {
  if (diffText.trim() === '') return [];
  return diffText
    .split(/(?=^diff --git )/m)
    .filter((block) => block.startsWith('diff --git '))
    .map(parseFileBlock);
}

function parseFileBlock(raw: string): FileDiff {
  const lines = raw.split('\n');
  const headerLine = lines[0];
  const headerMatch = headerLine.match(GIT_HEADER_RE);
  let path: string | null = headerMatch ? headerMatch[1] : null;
  let oldPath: string | null = null;
  let isBinary = false;
  const hunks: Hunk[] = [];
  let hunk: Hunk | null = null;
  let oldCursor = 0;
  let newCursor = 0;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];

    const renameFrom = line.match(RENAME_FROM_RE);
    if (renameFrom) {
      oldPath = renameFrom[1];
      continue;
    }
    const renameTo = line.match(RENAME_TO_RE);
    if (renameTo) {
      path = renameTo[1];
      continue;
    }
    if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
      isBinary = true;
      hunk = null;
      continue;
    }
    if (line.startsWith('@@ ')) {
      const hunkMatch = line.match(HUNK_HEADER_RE);
      if (!hunkMatch) {
        throw new HunkParseError(`malformed hunk header in "${path ?? headerLine}": "${line}"`);
      }
      const oldStart = Number(hunkMatch[1]);
      const oldLines = hunkMatch[2] === undefined ? 1 : Number(hunkMatch[2]);
      const newStart = Number(hunkMatch[3]);
      const newLines = hunkMatch[4] === undefined ? 1 : Number(hunkMatch[4]);
      hunk = { oldStart, oldLines, newStart, newLines, lines: [] };
      hunks.push(hunk);
      oldCursor = oldStart;
      newCursor = newStart;
      continue;
    }
    if (hunk && line.startsWith(' ')) {
      hunk.lines.push({ type: 'context', oldLine: oldCursor, newLine: newCursor, text: line.slice(1) });
      oldCursor += 1;
      newCursor += 1;
      continue;
    }
    if (hunk && line.startsWith('+')) {
      hunk.lines.push({ type: 'add', oldLine: null, newLine: newCursor, text: line.slice(1) });
      newCursor += 1;
      continue;
    }
    if (hunk && line.startsWith('-')) {
      hunk.lines.push({ type: 'del', oldLine: oldCursor, newLine: null, text: line.slice(1) });
      oldCursor += 1;
      continue;
    }
    if (hunk && line.startsWith('\\')) continue;
    hunk = null;
  }

  if (path === null) {
    throw new HunkParseError(`could not resolve file path from header: "${headerLine}"`);
  }
  return { path, oldPath, isBinary, hunks, sizeBytes: Buffer.byteLength(raw) };
}

export function isCommentable(
  files: FileDiff[],
  path: string,
  line: number,
  side: 'LEFT' | 'RIGHT',
): boolean {
  const file = files.find((f) => f.path === path);
  if (!file || file.isBinary) return false;
  return file.hunks.some((h) =>
    h.lines.some((hl) => (side === 'RIGHT' ? hl.newLine === line : hl.oldLine === line)),
  );
}

export function diffBytes(files: FileDiff[]): Map<string, number> {
  return new Map(files.map((f) => [f.path, f.sizeBytes]));
}
```

Run the same command again:

```bash
node --test plugins/lgtm/tests/hunks.test.ts
```

Expected output: the process exits zero and the test summary reports tests 14, pass 14, fail 0 (exact line prefixes vary by Node's default test reporter).

- [ ] **Step 3 — verify coverage in isolation**

Sibling tasks in the same dispatch wave (003 and 007 — see `000-overview.md`'s wave table) are writing other `plugins/lgtm/scripts/lib/**` files concurrently (task 011, also in this wave, only writes `plugins/lgtm/skills/review/references/*.md` and needs no such isolation). Scope the coverage gate to this task's own file rather than running the repo-wide `npm run test`, so a sibling task's in-progress state cannot produce a false failure or false pass here:

```bash
node --test --experimental-test-coverage \
  --test-coverage-include='plugins/lgtm/scripts/lib/hunks.ts' \
  --test-coverage-lines=95 --test-coverage-functions=95 \
  plugins/lgtm/tests/hunks.test.ts
```

Expected output: the same pass 14 / fail 0 summary as Step 2, followed by a coverage table reporting `hunks.ts` at 100% lines and 100% functions. Every branch is exercised by the fixtures above: rename vs. non-rename header resolution, both binary diff formats, all four omitted/explicit hunk-count combinations, every `HunkLine` type including the skipped `\ No newline at end of file` marker, both thrown-error paths, and the empty-input short circuit. This comfortably clears the 95% gate.

## Verification

The full, repo-wide gate for this file runs once at plan completion, via the `after_work` hook declared in `000-overview.md` (`npm run validate` then `npm run test` from the repo root, non-zero exit on either failing). Step 3 above is what gives this task's executor confidence before that final, repo-wide run happens — do not skip it just because the wave-wide run has not occurred yet.
