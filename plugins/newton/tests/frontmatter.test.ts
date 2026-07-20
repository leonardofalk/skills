import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFrontmatter, updateFrontmatterField, FrontmatterError } from '../scripts/lib/frontmatter.ts';

const DOC = '---\ntask: 3\nslug: build-x\nstatus: pending\n---\n\n# Body\n\ntext\n';

test('extracts data, yamlText and body', () => {
  const doc = extractFrontmatter(DOC);
  assert.deepEqual(doc.data, { task: 3, slug: 'build-x', status: 'pending' });
  assert.equal(doc.yamlText, 'task: 3\nslug: build-x\nstatus: pending\n');
  assert.equal(doc.body, '\n# Body\n\ntext\n');
});

test('rejects documents without a leading fence', () => {
  assert.throws(() => extractFrontmatter('# no fence\n'), FrontmatterError);
});

test('rejects unterminated frontmatter', () => {
  assert.throws(() => extractFrontmatter('---\na: 1\n'), FrontmatterError);
});

test('updateFrontmatterField replaces exactly one scalar line, body untouched', () => {
  const next = updateFrontmatterField(DOC, 'status', 'in_progress');
  assert.equal(next, '---\ntask: 3\nslug: build-x\nstatus: in_progress\n---\n\n# Body\n\ntext\n');
  assert.equal(extractFrontmatter(DOC).data.status, 'pending'); // input not mutated
});

test('updateFrontmatterField rejects unknown keys', () => {
  assert.throws(() => updateFrontmatterField(DOC, 'nope', 'x'), /no top-level key "nope"/);
});

test('updateFrontmatterField rejects non-scalar keys', () => {
  const doc = '---\nhooks:\n  plan:\n    before_write: []\nstatus: pending\n---\nB\n';
  assert.throws(() => updateFrontmatterField(doc, 'hooks', 'x'), /not a scalar/);
});
