import { updateFrontmatterField } from './frontmatter.ts';
import type { PlanDir, PlanStatus, TaskStatus } from './types.ts';

export class StatusError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StatusError';
  }
}

export interface FileUpdate { file: string; content: string }

const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  pending: ['in_progress'],
  in_progress: ['done', 'failed'],
  failed: ['pending'],
  blocked: ['pending'],
  done: [],
};

const PLAN_TRANSITIONS: Record<PlanStatus, readonly PlanStatus[]> = {
  draft: ['approved'],
  approved: ['ready'],
  ready: ['in_progress'],
  in_progress: ['done'],
  done: [],
};

export function transitiveDependents(plan: PlanDir, taskNumber: number): number[] {
  const out: number[] = [];
  const queue = [taskNumber];
  const seen = new Set<number>([taskNumber]);
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const t of plan.tasks) {
      const n = t.frontmatter.task;
      if (!seen.has(n) && t.frontmatter.requires.includes(id)) {
        seen.add(n);
        out.push(n);
        queue.push(n);
      }
    }
  }
  return [...out].sort((a, b) => a - b);
}

export function transitionTask(plan: PlanDir, taskNumber: number, next: TaskStatus): FileUpdate[] {
  const task = plan.tasks.find((t) => t.frontmatter.task === taskNumber);
  if (task === undefined) throw new StatusError(`no task ${taskNumber} in ${plan.dir}`);
  const current = task.frontmatter.status;
  if (!TASK_TRANSITIONS[current].includes(next)) {
    const allowed = TASK_TRANSITIONS[current].join(', ') || 'none';
    throw new StatusError(`illegal transition for task ${taskNumber}: ${current} -> ${next} (allowed: ${allowed})`);
  }
  const updates: FileUpdate[] = [
    { file: task.file, content: updateFrontmatterField(task.content, 'status', next) },
  ];
  if (next === 'failed') {
    for (const depId of transitiveDependents(plan, taskNumber)) {
      const dep = plan.tasks.find((t) => t.frontmatter.task === depId)!;
      if (dep.frontmatter.status === 'pending') {
        updates.push({ file: dep.file, content: updateFrontmatterField(dep.content, 'status', 'blocked') });
      }
    }
  }
  return updates;
}

export function transitionOverview(plan: PlanDir, next: PlanStatus): FileUpdate {
  const current = plan.overview.status;
  if (!PLAN_TRANSITIONS[current].includes(next)) {
    const allowed = PLAN_TRANSITIONS[current].join(', ') || 'none';
    throw new StatusError(`illegal overview transition: ${current} -> ${next} (allowed: ${allowed})`);
  }
  return { file: plan.overviewFile, content: updateFrontmatterField(plan.overviewContent, 'status', next) };
}
