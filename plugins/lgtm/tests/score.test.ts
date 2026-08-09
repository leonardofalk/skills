import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CRITERIA, type Criterion, type Finding, type Severity } from '../scripts/lib/types.ts';
import { decideVerdict, scoreCriterion, totalScore } from '../scripts/lib/score.ts';

function finding(criterion: Criterion, severity: Severity, overrides: Partial<Finding> = {}): Finding {
  return {
    criterion,
    severity,
    path: 'src/example.ts',
    line: 1,
    side: 'RIGHT',
    message: `${severity} finding in ${criterion}`,
    ...overrides,
  };
}

test('CRITERIA lists the five weighted criteria, spec first', () => {
  assert.deepEqual(CRITERIA, ['spec', 'security', 'quality', 'patterns', 'performance']);
});

test('scoreCriterion returns 100 when no finding belongs to the criterion', () => {
  assert.equal(scoreCriterion('spec', []), 100);
  assert.equal(scoreCriterion('spec', [finding('security', 'critical')]), 100);
});

test('scoreCriterion ignores findings that belong to a different criterion', () => {
  assert.equal(scoreCriterion('spec', [finding('spec', 'low'), finding('security', 'critical')]), 99);
});

test('scoreCriterion subtracts 50/25/8/1 for critical/high/medium/low', () => {
  assert.equal(scoreCriterion('spec', [finding('spec', 'critical')]), 50);
  assert.equal(scoreCriterion('spec', [finding('spec', 'high')]), 75);
  assert.equal(scoreCriterion('spec', [finding('spec', 'medium')]), 92);
  assert.equal(scoreCriterion('spec', [finding('spec', 'low')]), 99);
});

test('scoreCriterion floors at 0 and never goes negative', () => {
  const findings = [finding('spec', 'critical'), finding('spec', 'critical'), finding('spec', 'critical')];
  assert.equal(scoreCriterion('spec', findings), 0);
});

test('totalScore of five perfect criteria is 100', () => {
  const perCriterion: Record<Criterion, number> = {
    spec: 100, security: 100, quality: 100, patterns: 100, performance: 100,
  };
  assert.equal(totalScore(perCriterion), 100);
});

test('totalScore matches the overview worked example: one medium in spec -> 95.6', () => {
  const perCriterion: Record<Criterion, number> = {
    spec: 92, security: 100, quality: 100, patterns: 100, performance: 100,
  };
  assert.equal(totalScore(perCriterion), 95.6);
});

test('totalScore matches the overview worked example: three mediums in spec -> 86.8', () => {
  const perCriterion: Record<Criterion, number> = {
    spec: 76, security: 100, quality: 100, patterns: 100, performance: 100,
  };
  assert.equal(totalScore(perCriterion), 86.8);
});

test('totalScore matches the overview worked example: ten lows in spec -> 94.5', () => {
  const perCriterion: Record<Criterion, number> = {
    spec: 90, security: 100, quality: 100, patterns: 100, performance: 100,
  };
  assert.equal(totalScore(perCriterion), 94.5);
});

test('decideVerdict is a hard cutoff at the 90 threshold when findings are clean', () => {
  assert.equal(decideVerdict(89.9, [], 0), 'COMMENT');
  assert.equal(decideVerdict(90, [finding('spec', 'low')], 0), 'APPROVE');
});

test('decideVerdict blocks on any critical or high finding, or any unverified count, at a perfect total', () => {
  assert.equal(decideVerdict(100, [finding('spec', 'critical')], 0), 'COMMENT');
  assert.equal(decideVerdict(100, [finding('spec', 'high')], 0), 'COMMENT');
  assert.equal(decideVerdict(100, [], 1), 'COMMENT');
});

test('decideVerdict never returns anything other than APPROVE or COMMENT', () => {
  const totals = [0, 50, 89.9, 90, 94.5, 100];
  const severities: Severity[] = ['critical', 'high', 'medium', 'low'];
  const unverifiedCounts = [0, 1, 2];
  for (const total of totals) {
    for (const severity of severities) {
      for (const unverifiedCount of unverifiedCounts) {
        const verdict: string = decideVerdict(total, [finding('spec', severity)], unverifiedCount);
        assert.ok(verdict === 'APPROVE' || verdict === 'COMMENT');
      }
    }
  }
});
