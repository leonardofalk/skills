import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
import { computeWaves, DagError } from './lib/dag.ts';

export interface WavesReport {
  waves: number[][];
  next: number[];
  statuses: Record<string, string>;
}

export function buildWavesReport(dir: string): WavesReport {
  const plan = loadPlanDir(dir);
  const dag = plan.tasks.map((t) => ({ task: t.frontmatter.task, requires: t.frontmatter.requires }));
  const waves = computeWaves(dag);
  const done = new Set(
    plan.tasks.filter((t) => t.frontmatter.status === 'done').map((t) => t.frontmatter.task),
  );
  const next = plan.tasks
    .filter((t) => t.frontmatter.status === 'pending' && t.frontmatter.requires.every((r) => done.has(r)))
    .map((t) => t.frontmatter.task)
    .sort((a, b) => a - b);
  const statuses: Record<string, string> = {};
  for (const t of plan.tasks) statuses[String(t.frontmatter.task)] = t.frontmatter.status;
  return { waves, next, statuses };
}

export function main(argv: string[]): number {
  const [dir, ...rest] = argv;
  const nextOnly = rest.includes('--next');
  const unknown = rest.filter((a) => a !== '--next');
  if (dir === undefined || unknown.length > 0) {
    process.stderr.write('usage: plan-waves.ts <plan-dir> [--next]\n');
    return 2;
  }
  try {
    const report = buildWavesReport(dir);
    const payload = nextOnly ? { next: report.next } : report;
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return 0;
  } catch (e) {
    if (e instanceof PlanValidationError || e instanceof DagError) {
      process.stderr.write(`${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
