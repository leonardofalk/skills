import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
import { PLAN_STATUSES, TASK_STATUSES, type PlanStatus, type TaskStatus } from './lib/types.ts';
import { transitionTask, transitionOverview, StatusError, type FileUpdate } from './lib/status.ts';
import { cleanupGuardrailScripts } from './lib/guardrails.ts';

const USAGE =
  'usage: plan-status.ts <plan-dir> task <number> <status>\n' +
  '       plan-status.ts <plan-dir> overview <status>\n';

function statusOf(update: FileUpdate): string {
  const m = /^status: (.+)$/m.exec(update.content);
  return m === null ? 'unknown' : m[1];
}

export function main(argv: string[]): number {
  const [dir, kind, ...rest] = argv;
  if (dir === undefined || (kind !== 'task' && kind !== 'overview')) {
    process.stderr.write(USAGE);
    return 2;
  }
  try {
    const plan = loadPlanDir(dir);
    let updates: FileUpdate[];
    if (kind === 'task') {
      const [numberArg, statusArg, ...extra] = rest;
      const taskNumber = Number(numberArg);
      if (!Number.isInteger(taskNumber) || statusArg === undefined || extra.length > 0 ||
          !(TASK_STATUSES as readonly string[]).includes(statusArg)) {
        process.stderr.write(USAGE);
        return 2;
      }
      updates = transitionTask(plan, taskNumber, statusArg as TaskStatus);
    } else {
      const [statusArg, ...extra] = rest;
      if (statusArg === undefined || extra.length > 0 ||
          !(PLAN_STATUSES as readonly string[]).includes(statusArg)) {
        process.stderr.write(USAGE);
        return 2;
      }
      updates = [transitionOverview(plan, statusArg as PlanStatus)];
    }
    for (const u of updates) {
      writeFileSync(join(dir, u.file), u.content);
      process.stdout.write(`updated ${u.file}: status ${statusOf(u)}\n`);
    }
    if (kind === 'overview' && statusOf(updates[0]) === 'done') {
      cleanupGuardrailScripts(process.cwd(), plan.overview.plan);
    }
    return 0;
  } catch (e) {
    if (e instanceof PlanValidationError || e instanceof StatusError) {
      process.stderr.write(`${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
