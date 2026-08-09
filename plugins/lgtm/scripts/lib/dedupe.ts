import type { Finding } from './types.ts';
import { CRITERION_WEIGHTS } from './types.ts';
import { fingerprint } from './fingerprint.ts';

// Decision 5's fixed weight table is declared exactly once, as
// CRITERION_WEIGHTS in task 1's types.ts — imported above, never
// re-declared here, so the numbers cannot drift.

function locationKey(f: Finding): string {
  return `${f.path}:${f.line}:${f.side}`;
}

/**
 * Decision 6: when two findings share the same path + line + side,
 * only the highest-weighted criterion's finding survives — the rest
 * are dropped so one defect never produces two deductions and two
 * inline comments. A criterion may legitimately raise more than one
 * finding at the same location; those are never deduped against
 * each other. Relative order of survivors is preserved.
 */
export function resolveOverlaps(findings: Finding[]): Finding[] {
  const maxWeight = new Map<string, number>();
  for (const f of findings) {
    const key = locationKey(f);
    const weight = CRITERION_WEIGHTS[f.criterion];
    if (weight > (maxWeight.get(key) ?? -Infinity)) maxWeight.set(key, weight);
  }
  return findings.filter((f) => CRITERION_WEIGHTS[f.criterion] === maxWeight.get(locationKey(f)));
}

/**
 * Decision 13/14: drops any finding whose fingerprint already
 * exists among `postedFingerprints` (extracted via `parseMarkers`
 * from the PR's existing review comments), so a re-run never
 * reposts a finding that already has a live comment — even if a
 * rebase moved its line.
 */
export function suppressPosted(findings: Finding[], postedFingerprints: ReadonlySet<string>): Finding[] {
  return findings.filter((f) => !postedFingerprints.has(fingerprint(f)));
}
