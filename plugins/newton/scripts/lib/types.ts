export const TASK_STATUSES = ['pending', 'in_progress', 'done', 'failed', 'blocked'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const PLAN_STATUSES = ['draft', 'approved', 'ready', 'in_progress', 'done'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];
export interface HookEntry { uses: string; continue_on_error: boolean }
export interface PhaseHooks {
  plan: { before_write: HookEntry[]; after_write: HookEntry[] };
  work: { before_task: HookEntry[]; after_task: HookEntry[] };
}
export interface TaskFrontmatter {
  task: number; slug: string; requires: number[]; status: TaskStatus;
  model?: string; effort?: string; agent?: string; skills: string[]; files: string[];
}
export interface OverviewFrontmatter {
  plan: string; created: string; status: PlanStatus; tasks: number; hooks: PhaseHooks;
  prerequisites: string[];
}
export interface PlanTask {
  file: string; content: string; body: string; sizeBytes: number; frontmatter: TaskFrontmatter;
}
export interface PlanDir {
  dir: string; overviewFile: string; overviewContent: string;
  overview: OverviewFrontmatter; tasks: PlanTask[];
}
