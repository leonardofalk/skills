import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { extractFrontmatter } from './frontmatter.ts';
import type { YamlMap, YamlValue } from './yaml-lite.ts';
import {
  PLAN_STATUSES, TASK_STATUSES,
  type HookEntry, type OverviewFrontmatter, type PhaseHooks, type PlanDir,
  type PlanStatus, type PlanTask, type TaskFrontmatter, type TaskStatus,
} from './types.ts';

export class PlanValidationError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(issues.join('\n'));
    this.name = 'PlanValidationError';
    this.issues = issues;
  }
}

class Issues {
  readonly file: string;
  readonly list: string[] = [];
  constructor(file: string) {
    this.file = file;
  }
  add(msg: string): void {
    this.list.push(`${this.file}: ${msg}`);
  }
  throwIfAny(): void {
    if (this.list.length > 0) throw new PlanValidationError(this.list);
  }
}

const KEBAB = /^[a-z][a-z0-9-]*$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HOOK_USES = /^(skill|script):.+$/;
const TASK_KEYS = ['task', 'slug', 'requires', 'status', 'model', 'effort', 'agent', 'skills', 'files'];
const OVERVIEW_KEYS = ['plan', 'created', 'status', 'tasks', 'hooks', 'prerequisites'];

function isPositiveInt(v: YamlValue | undefined): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

function isMap(v: YamlValue | undefined): v is YamlMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkUnknownKeys(data: YamlMap, allowed: string[], issues: Issues): void {
  for (const key of Object.keys(data)) {
    if (!allowed.includes(key)) issues.add(`unknown frontmatter key "${key}"`);
  }
}

function relPathOk(p: string): boolean {
  if (p.startsWith('/') || p.includes('\\')) return false;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

export function emptyHooks(): PhaseHooks {
  return { before_plan: [], after_plan: [], before_work: [], after_work: [] };
}

const HOOK_POINTS = ['before_plan', 'after_plan', 'before_work', 'after_work'] as const;
type HookPoint = (typeof HOOK_POINTS)[number];
const HOOK_POINT_MIGRATION: Record<string, string> = {
  before_write: 'hooks: "before_write" is now "before_plan"',
  after_write: 'hooks: "after_write" is now "after_plan"',
  before_task: 'hooks: "before_task" was deleted, not renamed — per-task hooks no longer exist',
  after_task: 'hooks: "after_task" was deleted, not renamed — per-task hooks no longer exist',
};

function parseHookEntries(v: YamlValue | undefined, where: string, issues: Issues): HookEntry[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    issues.add(`${where} must be an array`);
    return [];
  }
  const out: HookEntry[] = [];
  for (const entry of v) {
    if (!isMap(entry)) {
      issues.add(`${where} entries must be maps with a "uses" key`);
      continue;
    }
    for (const k of Object.keys(entry)) {
      if (k !== 'uses' && k !== 'continue_on_error' && k !== 'check') issues.add(`${where}: unknown hook key "${k}"`);
    }
    if (typeof entry.uses !== 'string' || !HOOK_USES.test(entry.uses)) {
      issues.add(`${where}: "uses" must match skill:<name> or script:<path>`);
      continue;
    }
    if (entry.continue_on_error !== undefined && typeof entry.continue_on_error !== 'boolean') {
      issues.add(`${where}: "continue_on_error" must be a boolean`);
      continue;
    }
    if (entry.check !== undefined && typeof entry.check !== 'string') {
      issues.add(`${where}: "check" must be a string`);
      continue;
    }
    const parsed: HookEntry = { uses: entry.uses, continue_on_error: entry.continue_on_error === true };
    if (typeof entry.check === 'string') parsed.check = entry.check;
    out.push(parsed);
  }
  return out;
}

function parseHooks(v: YamlValue | undefined, issues: Issues): PhaseHooks {
  const hooks = emptyHooks();
  if (v === undefined) return hooks;
  if (!isMap(v)) {
    issues.add('"hooks" must be a map');
    return hooks;
  }
  for (const point of Object.keys(v)) {
    if (point in HOOK_POINT_MIGRATION) {
      issues.add(HOOK_POINT_MIGRATION[point]);
      continue;
    }
    if (!(HOOK_POINTS as readonly string[]).includes(point)) {
      issues.add(`hooks: unknown hook point "${point}"`);
      continue;
    }
    hooks[point as HookPoint] = parseHookEntries(v[point], `hooks.${point}`, issues);
  }
  return hooks;
}

export function parseTaskFrontmatter(data: YamlMap, file: string): TaskFrontmatter {
  const issues = new Issues(file);
  checkUnknownKeys(data, TASK_KEYS, issues);
  if (!isPositiveInt(data.task)) issues.add('"task" must be a positive integer');
  if (typeof data.slug !== 'string' || !KEBAB.test(data.slug)) issues.add('"slug" must be kebab-case');
  const requires: number[] = [];
  if (!Array.isArray(data.requires)) {
    issues.add('"requires" must be an array (use [] when empty)');
  } else {
    for (const r of data.requires) {
      if (isPositiveInt(r)) requires.push(r);
      else issues.add(`"requires" entries must be positive integers, got ${JSON.stringify(r)}`);
    }
  }
  if (typeof data.status !== 'string' || !(TASK_STATUSES as readonly string[]).includes(data.status)) {
    issues.add(`"status" must be one of: ${TASK_STATUSES.join(', ')}`);
  }
  for (const key of ['model', 'effort', 'agent']) {
    if (data[key] !== undefined && typeof data[key] !== 'string') issues.add(`"${key}" must be a string`);
  }
  const skills: string[] = [];
  if (data.skills !== undefined) {
    if (!Array.isArray(data.skills)) issues.add('"skills" must be an array of strings');
    else for (const s of data.skills) {
      if (typeof s === 'string') skills.push(s);
      else issues.add('"skills" entries must be strings');
    }
  }
  const files: string[] = [];
  if (!Array.isArray(data.files) || data.files.length === 0) {
    issues.add('"files" must be a non-empty array of repo-relative paths');
  } else {
    for (const f of data.files) {
      if (typeof f === 'string' && relPathOk(f)) files.push(f);
      else issues.add(`"files" entry must be a repo-relative path without "." or "..": ${JSON.stringify(f)}`);
    }
  }
  issues.throwIfAny();
  return {
    task: data.task as number,
    slug: data.slug as string,
    requires,
    status: data.status as TaskStatus,
    model: data.model as string | undefined,
    effort: data.effort as string | undefined,
    agent: data.agent as string | undefined,
    skills,
    files,
  };
}

export function parseOverviewFrontmatter(data: YamlMap, file: string): OverviewFrontmatter {
  const issues = new Issues(file);
  checkUnknownKeys(data, OVERVIEW_KEYS, issues);
  if (typeof data.plan !== 'string' || !KEBAB.test(data.plan)) issues.add('"plan" must be kebab-case');
  if (typeof data.created !== 'string' || !ISO_DATE.test(data.created)) issues.add('"created" must be YYYY-MM-DD');
  if (typeof data.status !== 'string' || !(PLAN_STATUSES as readonly string[]).includes(data.status)) {
    issues.add(`"status" must be one of: ${PLAN_STATUSES.join(', ')}`);
  }
  if (!isPositiveInt(data.tasks)) issues.add('"tasks" must be a positive integer');
  const hooks = parseHooks(data.hooks, issues);
  const prerequisites: string[] = [];
  if (data.prerequisites !== undefined) {
    if (!Array.isArray(data.prerequisites)) {
      issues.add('"prerequisites" must be an array of plan-directory names');
    } else {
      for (const p of data.prerequisites) {
        if (typeof p === 'string' && p.length > 0) prerequisites.push(p);
        else issues.add(`"prerequisites" entries must be non-empty strings, got ${JSON.stringify(p)}`);
      }
    }
  }
  issues.throwIfAny();
  return {
    plan: data.plan as string,
    created: data.created as string,
    status: data.status as PlanStatus,
    tasks: data.tasks as number,
    hooks,
    prerequisites,
  };
}

const TASK_FILE = /^\d{3}-[a-z][a-z0-9-]*\.md$/;

export function loadPlanDir(dir: string): PlanDir {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    throw new PlanValidationError([`cannot read plan directory: ${dir}`]);
  }
  const mdNames = names.filter((n) => TASK_FILE.test(n)).sort();
  const overviewNames = mdNames.filter((n) => n.startsWith('000-'));
  if (overviewNames.length !== 1) {
    throw new PlanValidationError([`${dir}: expected exactly one 000-*.md overview, found ${overviewNames.length}`]);
  }
  const overviewFile = overviewNames[0];
  const overviewContent = readFileSync(join(dir, overviewFile), 'utf8');
  const overview = parseOverviewFrontmatter(extractFrontmatter(overviewContent).data, overviewFile);

  const issues: string[] = [];
  const tasks: PlanTask[] = [];
  for (const name of mdNames) {
    if (name === overviewFile) continue;
    const content = readFileSync(join(dir, name), 'utf8');
    try {
      const { data, body } = extractFrontmatter(content);
      const frontmatter = parseTaskFrontmatter(data, name);
      const expected = `${String(frontmatter.task).padStart(3, '0')}-${frontmatter.slug}.md`;
      if (name !== expected) {
        issues.push(`${name}: expected filename "${expected}" from frontmatter task/slug`);
        continue;
      }
      tasks.push({ file: name, content, body, sizeBytes: Buffer.byteLength(content), frontmatter });
    } catch (e) {
      if (e instanceof PlanValidationError) issues.push(...e.issues);
      else issues.push(`${name}: ${(e as Error).message}`);
    }
  }
  if (issues.length > 0) throw new PlanValidationError(issues);
  return { dir, overviewFile, overviewContent, overview, tasks };
}
