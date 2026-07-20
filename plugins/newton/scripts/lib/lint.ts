import type { NewtonConfig } from './config.ts';
import type { PlanDir } from './types.ts';
import { computeWaves, DagError } from './dag.ts';

export interface LintFinding { severity: 'error' | 'warning'; file: string; message: string }

const KB = 1024;
const PLACEHOLDER = /\b(?:TBD|TODO|FIXME)\b|implement later/;

export function lintPlan(plan: PlanDir, config: NewtonConfig): LintFinding[] {
  const findings: LintFinding[] = [];
  const error = (file: string, message: string): void => {
    findings.push({ severity: 'error', file, message });
  };
  const warning = (file: string, message: string): void => {
    findings.push({ severity: 'warning', file, message });
  };

  if (plan.overview.tasks !== plan.tasks.length) {
    error(plan.overviewFile, `frontmatter says tasks: ${plan.overview.tasks} but ${plan.tasks.length} task files exist`);
  }

  const bySlug = new Map<string, number[]>();
  for (const t of plan.tasks) {
    bySlug.set(t.frontmatter.slug, [...(bySlug.get(t.frontmatter.slug) ?? []), t.frontmatter.task]);
  }
  for (const [slug, ids] of bySlug) {
    if (ids.length > 1) error(plan.dir, `duplicate slug "${slug}" used by tasks ${ids.join(', ')}`);
  }

  const { warn_kb, fail_kb } = config.plan.task_size;
  for (const t of plan.tasks) {
    if (t.sizeBytes > fail_kb * KB) {
      error(t.file, `task file is ${t.sizeBytes} bytes, above the ${fail_kb} KB hard limit — split the task`);
    } else if (t.sizeBytes > warn_kb * KB) {
      warning(t.file, `task file is ${t.sizeBytes} bytes, above the ${warn_kb} KB warning threshold`);
    }
    const hit = PLACEHOLDER.exec(t.body);
    if (hit !== null) error(t.file, `placeholder "${hit[0]}" found — tasks must be fully specified`);
  }

  let waves: number[][] | null = null;
  try {
    waves = computeWaves(plan.tasks.map((t) => ({ task: t.frontmatter.task, requires: t.frontmatter.requires })));
  } catch (e) {
    if (e instanceof DagError) error(plan.dir, e.message);
    else throw e;
  }

  if (waves !== null) {
    const filesByTask = new Map(plan.tasks.map((t) => [t.frontmatter.task, t.frontmatter.files]));
    for (const wave of waves) {
      const owners = new Map<string, number[]>();
      for (const id of wave) {
        for (const f of filesByTask.get(id) ?? []) {
          owners.set(f, [...(owners.get(f) ?? []), id]);
        }
      }
      for (const [f, ids] of owners) {
        if (ids.length > 1) {
          error(plan.dir, `same-wave collision: tasks ${ids.join(', ')} both touch "${f}" — add a dependency between them`);
        }
      }
    }
  }

  const rank = { error: 0, warning: 1 };
  return [...findings].sort((a, b) => rank[a.severity] - rank[b.severity]);
}
