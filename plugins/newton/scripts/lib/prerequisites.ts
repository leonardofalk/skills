import { join } from 'node:path';
import { loadPlanDir, PlanValidationError } from './plan.ts';
import { specsDir } from './paths.ts';
import type { PlanDir } from './types.ts';
import type { LintFinding } from './lint.ts';

export function checkPrerequisites(plan: PlanDir, root: string): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const dirName of plan.overview.prerequisites) {
    let prereq: PlanDir;
    try {
      prereq = loadPlanDir(join(specsDir(root), dirName));
    } catch (e) {
      const reason = e instanceof PlanValidationError ? e.issues.join('; ') : (e as Error).message;
      findings.push({
        severity: 'error',
        file: plan.overviewFile,
        message: `prerequisite "${dirName}" could not be loaded: ${reason}`,
      });
      continue;
    }
    if (prereq.overview.status !== 'done') {
      findings.push({
        severity: 'error',
        file: plan.overviewFile,
        message: `prerequisite "${dirName}" (plan: ${prereq.overview.plan}) is not done yet (status: ${prereq.overview.status}) — run newton:work on it first`,
      });
    }
  }
  return findings;
}
