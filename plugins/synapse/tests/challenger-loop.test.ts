import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChallengeTracker, DEFAULT_MAX_CHALLENGE_ROUNDS } from '../scripts/lib/challenger-loop.ts';

test('DEFAULT_MAX_CHALLENGE_ROUNDS is 2', () => {
  assert.equal(DEFAULT_MAX_CHALLENGE_ROUNDS, 2);
});

test('a fresh tracker allows challenging an unseen key', () => {
  const tracker = new ChallengeTracker();
  assert.equal(tracker.shouldChallenge('q1'), true);
});

test('roundsSoFar on an unseen key is 0', () => {
  const tracker = new ChallengeTracker();
  assert.equal(tracker.roundsSoFar('q1'), 0);
});

test('a tracker built with the default maxRounds allows exactly DEFAULT_MAX_CHALLENGE_ROUNDS rounds', () => {
  const tracker = new ChallengeTracker();
  for (let round = 0; round < DEFAULT_MAX_CHALLENGE_ROUNDS; round += 1) {
    assert.equal(tracker.shouldChallenge('q1'), true);
    tracker.recordRound('q1');
  }
  assert.equal(tracker.roundsSoFar('q1'), DEFAULT_MAX_CHALLENGE_ROUNDS);
  assert.equal(tracker.shouldChallenge('q1'), false);
});

test('recordRound on one key does not affect a different, unrelated key', () => {
  const tracker = new ChallengeTracker();
  tracker.recordRound('q1');
  tracker.recordRound('q1');
  assert.equal(tracker.shouldChallenge('q1'), false);
  assert.equal(tracker.shouldChallenge('q2'), true);
  assert.equal(tracker.roundsSoFar('q2'), 0);
});

test('a custom maxRounds is honored instead of the default', () => {
  const tracker = new ChallengeTracker(1);
  assert.equal(tracker.shouldChallenge('q1'), true);
  tracker.recordRound('q1');
  assert.equal(tracker.roundsSoFar('q1'), 1);
  assert.equal(tracker.shouldChallenge('q1'), false);
});

test('recordRound increments the counter on each call', () => {
  const tracker = new ChallengeTracker(5);
  tracker.recordRound('q1');
  tracker.recordRound('q1');
  tracker.recordRound('q1');
  assert.equal(tracker.roundsSoFar('q1'), 3);
});
