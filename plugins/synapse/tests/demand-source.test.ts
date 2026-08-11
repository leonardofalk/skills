import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDemandItem } from '../scripts/lib/demand-source.ts';
import type { DemandItem } from '../scripts/lib/types.ts';

const VALID_ITEM: DemandItem = {
  ref: 'owner/repo#123',
  title: 'Add dark mode toggle',
  body: 'Users have asked for a dark mode toggle in settings.',
  comments: ['+1 from the team', 'Can we ship this behind a flag?'],
  url: 'https://github.com/owner/repo/issues/123',
};

function withoutField(field: keyof DemandItem): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...VALID_ITEM };
  delete clone[field];
  return clone;
}

test('isDemandItem accepts a fully valid DemandItem', () => {
  assert.equal(isDemandItem(VALID_ITEM), true);
});

test('isDemandItem accepts an item with zero comments', () => {
  assert.equal(isDemandItem({ ...VALID_ITEM, comments: [] }), true);
});

const REQUIRED_FIELDS: Array<keyof DemandItem> = ['ref', 'title', 'body', 'comments', 'url'];
for (const field of REQUIRED_FIELDS) {
  test(`isDemandItem rejects a DemandItem missing "${field}"`, () => {
    assert.equal(isDemandItem(withoutField(field)), false);
  });
}

const WRONG_TYPES: Array<[keyof DemandItem, unknown]> = [
  ['ref', 123],
  ['title', null],
  ['body', ['not', 'a', 'string']],
  ['comments', 'not an array'],
  ['comments', [1, 2, 3]],
  ['url', {}],
];
for (const [field, badValue] of WRONG_TYPES) {
  test(`isDemandItem rejects "${field}" set to ${JSON.stringify(badValue)}`, () => {
    assert.equal(isDemandItem({ ...VALID_ITEM, [field]: badValue }), false);
  });
}

const NON_OBJECT_INPUTS: Array<[string, unknown]> = [
  ['null', null],
  ['undefined', undefined],
  ['an array', []],
  ['a string', 'nope'],
  ['a number', 5],
];
for (const [name, input] of NON_OBJECT_INPUTS) {
  test(`isDemandItem rejects ${name} as top-level input`, () => {
    assert.equal(isDemandItem(input), false);
  });
}
