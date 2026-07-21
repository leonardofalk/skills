import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkText } from '../scripts/lib/chunk.ts';

test('empty text produces no chunks', () => {
  assert.deepEqual(chunkText('', 60, 10), []);
});

test('text shorter than chunkLines produces exactly one chunk covering it all', () => {
  const text = 'a\nb\nc';
  assert.deepEqual(chunkText(text, 60, 10), [{ startLine: 1, endLine: 3, text: 'a\nb\nc' }]);
});

test('text exactly one window produces one chunk with no trailing empty chunk', () => {
  const lines = Array.from({ length: 10 }, (_, i) => `L${i + 1}`);
  const chunks = chunkText(lines.join('\n'), 10, 2);
  assert.equal(chunks.length, 1);
  assert.deepEqual(chunks[0], { startLine: 1, endLine: 10, text: lines.join('\n') });
});

test('overlapping windows cover every line with the documented overlap', () => {
  const lines = Array.from({ length: 10 }, (_, i) => `L${i + 1}`);
  const chunks = chunkText(lines.join('\n'), 4, 1);
  assert.deepEqual(chunks.map((c) => [c.startLine, c.endLine]), [
    [1, 4], [4, 7], [7, 10],
  ]);
  assert.equal(chunks[0].text, 'L1\nL2\nL3\nL4');
  assert.equal(chunks[1].text, 'L4\nL5\nL6\nL7'); // line 4 appears in both — the overlap
});

test('a single line of text produces one chunk', () => {
  assert.deepEqual(chunkText('only line', 60, 10), [{ startLine: 1, endLine: 1, text: 'only line' }]);
});
