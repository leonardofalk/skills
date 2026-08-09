import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Finding } from '../scripts/lib/types.ts';
import { fingerprint, marker, parseMarkers } from '../scripts/lib/fingerprint.ts';
import { resolveOverlaps, suppressPosted } from '../scripts/lib/dedupe.ts';

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    criterion: 'spec',
    severity: 'medium',
    path: 'src/a.ts',
    line: 10,
    side: 'RIGHT',
    message: 'Missing validation on `email` field',
    ...overrides,
  };
}

test('fingerprint is a 12-character lowercase hex string', () => {
  assert.match(fingerprint(finding()), /^[0-9a-f]{12}$/);
});

test('fingerprint is stable for the identical finding', () => {
  assert.equal(fingerprint(finding()), fingerprint(finding()));
});

test('fingerprint ignores the line number', () => {
  assert.equal(fingerprint(finding({ line: 10 })), fingerprint(finding({ line: 999 })));
});

test('fingerprint ignores case and whitespace differences in the message', () => {
  const a = finding({ message: 'Missing validation on email field' });
  const b = finding({ message: '  missing   VALIDATION on email field  ' });
  assert.equal(fingerprint(a), fingerprint(b));
});

test('fingerprint unwraps backtick code spans without deleting their contents', () => {
  const a = finding({ message: 'Add a null check for `req.body.email`' });
  const b = finding({ message: 'Add a null check for req.body.email' });
  assert.equal(fingerprint(a), fingerprint(b));
});

test('fingerprint changes when the criterion, path or message meaningfully differs', () => {
  assert.notEqual(fingerprint(finding({ criterion: 'spec' })), fingerprint(finding({ criterion: 'quality' })));
  assert.notEqual(fingerprint(finding({ path: 'src/a.ts' })), fingerprint(finding({ path: 'src/b.ts' })));
  assert.notEqual(
    fingerprint(finding({ message: 'Missing validation on email field' })),
    fingerprint(finding({ message: 'Missing validation on password field' })),
  );
});

test('marker wraps a fingerprint in the v1 HTML comment format', () => {
  assert.equal(marker('abc123abc123'), '<!-- lgtm:v1:abc123abc123 -->');
});

test('parseMarkers tolerates none, one, several and foreign HTML comments', () => {
  assert.deepEqual(parseMarkers('Looks good, just one nit.'), []);
  assert.deepEqual(parseMarkers('Missing validation.\n\n<!-- lgtm:v1:abc123abc123 -->'), ['abc123abc123']);
  assert.deepEqual(
    parseMarkers('<!-- lgtm:v1:aaaaaaaaaaaa --> one\n<!-- lgtm:v1:bbbbbbbbbbbb --> two'),
    ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'],
  );
  assert.deepEqual(parseMarkers('<!-- other-tool:xyz --> hello\n<!-- lgtm:v1:cccccccccccc -->'), ['cccccccccccc']);
});

test('marker and parseMarkers round-trip a real fingerprint', () => {
  const fp = fingerprint(finding());
  assert.deepEqual(parseMarkers(marker(fp)), [fp]);
});

test('resolveOverlaps keeps only the higher-weighted criterion at an identical location', () => {
  const specFinding = finding({ criterion: 'spec', message: 'contract mismatch' });
  const qualityFinding = finding({ criterion: 'quality', message: 'nesting too deep' });
  assert.deepEqual(resolveOverlaps([qualityFinding, specFinding]), [specFinding]);
});

test('resolveOverlaps preserves the original relative order of survivors', () => {
  const a = finding({ path: 'a.ts', line: 1, criterion: 'spec' });
  const dupLoser = finding({ path: 'a.ts', line: 1, criterion: 'patterns', message: 'style nit' });
  const b = finding({ path: 'b.ts', line: 1, criterion: 'security' });
  assert.deepEqual(resolveOverlaps([a, dupLoser, b]), [a, b]);
});

test('resolveOverlaps leaves findings at different lines, or different sides of one line, untouched', () => {
  const a = finding({ line: 1 });
  const b = finding({ line: 2, criterion: 'security' });
  assert.deepEqual(resolveOverlaps([a, b]), [a, b]);
  const left = finding({ side: 'LEFT', criterion: 'quality' });
  const right = finding({ side: 'RIGHT', criterion: 'spec' });
  assert.deepEqual(resolveOverlaps([left, right]), [left, right]);
});

test('resolveOverlaps keeps every finding when the top criterion reports more than one at a location', () => {
  const first = finding({ criterion: 'spec', message: 'contract mismatch' });
  const second = finding({ criterion: 'spec', message: 'missing edge case' });
  assert.deepEqual(resolveOverlaps([first, second]), [first, second]);
});

test('resolveOverlaps of an empty array is an empty array', () => {
  assert.deepEqual(resolveOverlaps([]), []);
});

test('suppressPosted removes only findings whose fingerprint is already posted', () => {
  const f = finding();
  assert.deepEqual(suppressPosted([f], new Set([fingerprint(f)])), []);
  assert.deepEqual(suppressPosted([f], new Set(['0000000000cc'])), [f]);
});

test('suppressPosted keeps everything when the posted set is empty', () => {
  const findings = [finding({ line: 1 }), finding({ line: 2, criterion: 'security' })];
  assert.deepEqual(suppressPosted(findings, new Set()), findings);
});

test('suppressPosted survives a rebase: a shifted line still matches the fingerprint posted before it', () => {
  const beforeRebase = finding({ line: 10 });
  const afterRebase = finding({ line: 47 });
  assert.deepEqual(suppressPosted([afterRebase], new Set([fingerprint(beforeRebase)])), []);
});
