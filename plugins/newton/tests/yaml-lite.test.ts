import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYamlLite, YamlLiteError } from '../scripts/lib/yaml-lite.ts';

test('parses scalar types', () => {
  const out = parseYamlLite('name: newton\ncount: 3\nratio: 0.5\nneg: -2\nflag: true\noff: false\n');
  assert.deepEqual(out, { name: 'newton', count: 3, ratio: 0.5, neg: -2, flag: true, off: false });
});

test('parses quoted strings and colon-bearing values', () => {
  const out = parseYamlLite('a: "hello world"\nb: \'x\'\nuses: skill:my-verify\n');
  assert.deepEqual(out, { a: 'hello world', b: 'x', uses: 'skill:my-verify' });
});

test('parses flow arrays including empty', () => {
  const out = parseYamlLite('requires: [1, 2]\nskills: [a, b-c]\nnone: []\n');
  assert.deepEqual(out, { requires: [1, 2], skills: ['a', 'b-c'], none: [] });
});

test('parses nested mappings at 2-space indent', () => {
  const out = parseYamlLite('plan:\n  task_size:\n    warn_kb: 16\n    fail_kb: 32\n  rewrite_attempts: 2\n');
  assert.deepEqual(out, { plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 } });
});

test('parses block sequences of scalars', () => {
  const out = parseYamlLite('files:\n  - a/b.ts\n  - c.md\n');
  assert.deepEqual(out, { files: ['a/b.ts', 'c.md'] });
});

test('parses block sequences of flat maps (hook entries)', () => {
  const src = 'before_write:\n  - uses: skill:x\n    continue_on_error: false\n  - uses: script:y.ts\n';
  assert.deepEqual(parseYamlLite(src), {
    before_write: [
      { uses: 'skill:x', continue_on_error: false },
      { uses: 'script:y.ts' },
    ],
  });
});

test('ignores comments and blank lines', () => {
  assert.deepEqual(parseYamlLite('# top\n\na: 1\n# mid\nb: 2\n'), { a: 1, b: 2 });
});

test('empty input yields empty map', () => {
  assert.deepEqual(parseYamlLite(''), {});
});

const bad: Array<[string, string, RegExp]> = [
  ['tab', 'a:\tx\n', /tabs/],
  ['odd indent', 'a:\n   b: 1\n', /multiple of 2/],
  ['duplicate key', 'a: 1\na: 2\n', /duplicate key "a"/],
  ['no space after colon', 'a:1\n', /expected "key: value"/],
  ['unterminated flow array', 'a: [1, 2\n', /unterminated/],
  ['key without value', 'a:\nb: 1\n', /has no value/],
  ['sequence at top level', '- a\n', /top level must be a mapping/],
  ['stray deep indent', 'a: 1\n    b: 2\n', /unexpected indentation|unparsed/],
  ['nested block in sequence item', 'h:\n  - uses: x\n    deep:\n      k: 1\n', /not supported|has no value/],
];
for (const [name, src, re] of bad) {
  test(`rejects ${name}`, () => {
    assert.throws(() => parseYamlLite(src), (e: unknown) => e instanceof YamlLiteError && re.test((e as Error).message));
  });
}

test('errors carry 1-based line numbers', () => {
  try {
    parseYamlLite('ok: 1\nbroken\n');
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e instanceof YamlLiteError);
    assert.equal(e.line, 2);
  }
});
