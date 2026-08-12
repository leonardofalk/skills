import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSelfApprovalRejection, buildFallbackAggregate } from '../scripts/lib/review-fallback.ts';

test('isSelfApprovalRejection returns true when stderr contains the verbatim GitHub 422 message', () => {
  const stderr = 'submit-review: gh exited 2: gh: Can not approve your own pull request (HTTP 422)\n';
  assert.equal(isSelfApprovalRejection(stderr), true);
});

test('isSelfApprovalRejection returns false for an unrelated gh failure', () => {
  const stderr = 'submit-review: gh exited 2: HTTP 500: Internal Server Error\n';
  assert.equal(isSelfApprovalRejection(stderr), false);
});

test('isSelfApprovalRejection returns false for an empty string', () => {
  assert.equal(isSelfApprovalRejection(''), false);
});

test('buildFallbackAggregate overwrites verdict to COMMENT and preserves every other key', () => {
  const original = { verdict: 'APPROVE', total: 98, perCriterion: { spec: 100 }, toPost: [], overflow: [], unverified: 0 };
  const fallback = buildFallbackAggregate(original);
  assert.deepEqual(fallback, { ...original, verdict: 'COMMENT' });
});

test('buildFallbackAggregate does not mutate the original object', () => {
  const original = { verdict: 'APPROVE', total: 98 };
  buildFallbackAggregate(original);
  assert.equal(original.verdict, 'APPROVE');
});

test('buildFallbackAggregate is a no-op on verdict when the input is already COMMENT', () => {
  const original = { verdict: 'COMMENT', total: 40, findings: ['x'] };
  const fallback = buildFallbackAggregate(original);
  assert.deepEqual(fallback, original);
});
