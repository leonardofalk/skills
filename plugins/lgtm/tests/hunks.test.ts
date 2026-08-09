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
