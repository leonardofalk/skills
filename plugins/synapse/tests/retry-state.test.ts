import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RetryTracker, DEFAULT_MAX_RETRY_ATTEMPTS, type RetryAggregate } from '../scripts/lib/retry-state.ts';

function aggregate(overrides: Partial<RetryAggregate> = {}): RetryAggregate {
  return {
    verdict: 'APPROVE',
    unverified: 0,
    toPost: [],
    overflow: [],
    ...overrides,
  };
}

test('DEFAULT_MAX_RETRY_ATTEMPTS is 2', () => {
  assert.equal(DEFAULT_MAX_RETRY_ATTEMPTS, 2);
});

test('decide returns promote when not failing', () => {
  const tracker = new RetryTracker();
  assert.equal(tracker.decide(aggregate()), 'promote');
});

test('decide escalates immediately on a spec finding in toPost, zero attempts spent', () => {
  const tracker = new RetryTracker();
  const result = tracker.decide(aggregate({ verdict: 'COMMENT', toPost: [{ criterion: 'spec' }] }));
  assert.equal(result, 'escalate');
});

test('decide retries when failing on verdict COMMENT, no spec finding, attempts remain', () => {
  const tracker = new RetryTracker();
  const result = tracker.decide(aggregate({ verdict: 'COMMENT', toPost: [{ criterion: 'quality' }] }));
  assert.equal(result, 'retry');
});

test('decide retries when failing on unverified > 0, no spec finding, attempts remain', () => {
  const tracker = new RetryTracker();
  const result = tracker.decide(aggregate({ unverified: 2 }));
  assert.equal(result, 'retry');
});

test('decide escalates once attemptsSoFar reaches the default max of 2', () => {
  const tracker = new RetryTracker();
  tracker.recordAttempt();
  tracker.recordAttempt();
  assert.equal(tracker.attemptsSoFar(), 2);
  const result = tracker.decide(aggregate({ verdict: 'COMMENT' }));
  assert.equal(result, 'escalate');
});

test('recordAttempt increments the counter on each call', () => {
  const tracker = new RetryTracker();
  tracker.recordAttempt();
  tracker.recordAttempt();
  tracker.recordAttempt();
  assert.equal(tracker.attemptsSoFar(), 3);
});

test('a custom maxAttempts is honored instead of the default', () => {
  const tracker = new RetryTracker(1);
  assert.equal(tracker.decide(aggregate({ verdict: 'COMMENT' })), 'retry');
  tracker.recordAttempt();
  assert.equal(tracker.attemptsSoFar(), 1);
  assert.equal(tracker.decide(aggregate({ verdict: 'COMMENT' })), 'escalate');
});
