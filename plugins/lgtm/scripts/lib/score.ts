import type { Criterion, Finding } from './types.ts';
// Decision 5's weights and the scoring model's severity deductions are declared exactly
// once, in task 1's types.ts — imported directly here, the same way task 7's dedupe.ts
// imports CRITERION_WEIGHTS. Never re-declared in this file.
import { CRITERIA, CRITERION_WEIGHTS, SEVERITY_DEDUCTIONS } from './types.ts';

const SCORE_FLOOR = 0;
const SCORE_CEILING = 100;
const DECIMAL_PLACES_FACTOR = 10;
const APPROVE_TOTAL_THRESHOLD = 90;

/** 100 minus a fixed deduction per finding severity, floored at 0. */
export function scoreCriterion(criterion: Criterion, findings: readonly Finding[]): number {
  const deduction = findings
    .filter((f) => f.criterion === criterion)
    .reduce((sum, f) => sum + SEVERITY_DEDUCTIONS[f.severity], 0);
  return Math.max(SCORE_FLOOR, SCORE_CEILING - deduction);
}

/** Weighted sum of the five criterion scores, rounded to one decimal — see Interfaces for why this is a single division. */
export function totalScore(perCriterion: Record<Criterion, number>): number {
  const weightedSum = CRITERIA.reduce(
    (sum, criterion) => sum + perCriterion[criterion] * CRITERION_WEIGHTS[criterion],
    0,
  );
  return Math.round(weightedSum / DECIMAL_PLACES_FACTOR) / DECIMAL_PLACES_FACTOR;
}

/** Pure arithmetic verdict (decision 3/4). 'REQUEST_CHANGES' is unreachable — not a member of this return type. */
export function decideVerdict(
  total: number,
  findings: readonly Finding[],
  unverifiedCount: number,
): 'APPROVE' | 'COMMENT' {
  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const highCount = findings.filter((f) => f.severity === 'high').length;
  const meetsBar =
    total >= APPROVE_TOTAL_THRESHOLD && criticalCount === 0 && highCount === 0 && unverifiedCount === 0;
  return meetsBar ? 'APPROVE' : 'COMMENT';
}
