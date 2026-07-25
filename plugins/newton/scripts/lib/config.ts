import { readFileSync } from 'node:fs';
import { configFile } from './paths.ts';
import type { HookEntry } from './types.ts';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonMap = { [key: string]: JsonValue };

export interface KnowledgeConfig {
  include: string[];
  exclude: string[];
  chunk_lines: number;
  chunk_overlap: number;
  default_top_k: number;
  auto_recall: 'phase' | 'prompt' | 'off';
}

export interface HooksConfig {
  before_plan: HookEntry[];
  after_plan: HookEntry[];
  before_work: HookEntry[];
  after_work: HookEntry[];
}

export interface NewtonConfig {
  plan: { task_size: { warn_kb: number; fail_kb: number }; rewrite_attempts: number };
  work: { commit_per_task: boolean };
  context_monitor: { warn_at: number };
  hooks: HooksConfig;
  knowledge: KnowledgeConfig;
}

const CONFIG_LABEL = '.newton/config.json';
const HOOK_USES = /^(skill|script):.+$/;
const HOOK_ENTRY_KEYS = ['uses', 'continue_on_error', 'check'];
const HOOK_POINTS = ['before_plan', 'after_plan', 'before_work', 'after_work'] as const;
const AUTO_RECALL_VALUES = ['phase', 'prompt', 'off'] as const;

export function defaultConfig(): NewtonConfig {
  return {
    plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 },
    work: { commit_per_task: true },
    context_monitor: { warn_at: 0.5 },
    hooks: { before_plan: [], after_plan: [], before_work: [], after_work: [] },
    knowledge: {
      include: ['**/*'],
      exclude: ['node_modules/**', '.git/**', '.newton/tmp/**', '.newton/db/**', 'dist/**', 'build/**'],
      chunk_lines: 60,
      chunk_overlap: 10,
      default_top_k: 8,
      auto_recall: 'phase',
    },
  };
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(`${CONFIG_LABEL}: ${message}`);
    this.name = 'ConfigError';
  }
}

function isMap(v: JsonValue | undefined): v is JsonMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requireMap(v: JsonValue, name: string): JsonMap {
  if (!isMap(v)) throw new ConfigError(`${name} must be a map`);
  return v;
}

function checkKeys(map: JsonMap, allowed: string[], where: string): void {
  for (const key of Object.keys(map)) {
    if (!allowed.includes(key)) throw new ConfigError(`${where}unknown key "${key}"`);
  }
}

function positiveNumber(v: JsonValue, name: string): number {
  if (typeof v !== 'number' || v <= 0) throw new ConfigError(`${name} must be a positive number`);
  return v;
}

function positiveInteger(v: JsonValue, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) {
    throw new ConfigError(`${name} must be a positive integer`);
  }
  return v;
}

function stringArray(v: JsonValue, name: string): string[] {
  if (!Array.isArray(v)) throw new ConfigError(`${name} must be an array of strings`);
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string') throw new ConfigError(`${name} entries must be strings`);
    out.push(item);
  }
  return out;
}

function autoRecallValue(v: JsonValue, name: string): 'phase' | 'prompt' | 'off' {
  if (typeof v !== 'string' || !(AUTO_RECALL_VALUES as readonly string[]).includes(v)) {
    throw new ConfigError(`${name} must be one of: ${AUTO_RECALL_VALUES.join(', ')}`);
  }
  return v as 'phase' | 'prompt' | 'off';
}

function hookEntryArray(v: JsonValue, name: string): HookEntry[] {
  if (!Array.isArray(v)) throw new ConfigError(`${name} must be an array`);
  const out: HookEntry[] = [];
  for (const entry of v) {
    if (!isMap(entry)) throw new ConfigError(`${name} entries must be maps with a "uses" key`);
    checkKeys(entry, HOOK_ENTRY_KEYS, `${name}: `);
    if (typeof entry.uses !== 'string' || !HOOK_USES.test(entry.uses)) {
      throw new ConfigError(`${name}: "uses" must match skill:<name> or script:<path>`);
    }
    if (entry.continue_on_error !== undefined && typeof entry.continue_on_error !== 'boolean') {
      throw new ConfigError(`${name}: "continue_on_error" must be a boolean`);
    }
    if (entry.check !== undefined && typeof entry.check !== 'string') {
      throw new ConfigError(`${name}: "check" must be a string`);
    }
    const hookEntry: HookEntry = { uses: entry.uses, continue_on_error: entry.continue_on_error === true };
    if (typeof entry.check === 'string') hookEntry.check = entry.check;
    out.push(hookEntry);
  }
  return out;
}

function mergeHooks(data: JsonValue, base: HooksConfig): HooksConfig {
  const hooks = requireMap(data, 'hooks');
  checkKeys(hooks, [...HOOK_POINTS], 'hooks: ');
  const next = { ...base };
  for (const point of HOOK_POINTS) {
    if (hooks[point] !== undefined) next[point] = hookEntryArray(hooks[point], `hooks.${point}`);
  }
  return next;
}

function mergeKnowledge(data: JsonValue, base: KnowledgeConfig): KnowledgeConfig {
  const knowledge = requireMap(data, 'knowledge');
  checkKeys(knowledge, ['include', 'exclude', 'chunk_lines', 'chunk_overlap', 'default_top_k', 'auto_recall'], 'knowledge: ');
  const next: KnowledgeConfig = {
    include: knowledge.include !== undefined ? stringArray(knowledge.include, 'knowledge.include') : base.include,
    exclude: knowledge.exclude !== undefined ? stringArray(knowledge.exclude, 'knowledge.exclude') : base.exclude,
    chunk_lines: knowledge.chunk_lines !== undefined
      ? positiveInteger(knowledge.chunk_lines, 'knowledge.chunk_lines')
      : base.chunk_lines,
    chunk_overlap: knowledge.chunk_overlap !== undefined
      ? positiveInteger(knowledge.chunk_overlap, 'knowledge.chunk_overlap')
      : base.chunk_overlap,
    default_top_k: knowledge.default_top_k !== undefined
      ? positiveInteger(knowledge.default_top_k, 'knowledge.default_top_k')
      : base.default_top_k,
    auto_recall: knowledge.auto_recall !== undefined
      ? autoRecallValue(knowledge.auto_recall, 'knowledge.auto_recall')
      : base.auto_recall,
  };
  if (next.include.length === 0) throw new ConfigError('knowledge.include must not be empty');
  if (next.chunk_overlap >= next.chunk_lines) {
    throw new ConfigError(
      `knowledge.chunk_overlap (${next.chunk_overlap}) must be less than knowledge.chunk_lines (${next.chunk_lines})`,
    );
  }
  return next;
}

export function mergeConfig(data: JsonMap): NewtonConfig {
  const config = defaultConfig();
  checkKeys(data, ['plan', 'work', 'context_monitor', 'hooks', 'knowledge'], '');

  if (data.plan !== undefined) {
    const plan = requireMap(data.plan, 'plan');
    checkKeys(plan, ['task_size', 'rewrite_attempts'], 'plan: ');
    if (plan.task_size !== undefined) {
      const size = requireMap(plan.task_size, 'plan.task_size');
      checkKeys(size, ['warn_kb', 'fail_kb'], 'task_size: ');
      if (size.warn_kb !== undefined) config.plan.task_size.warn_kb = positiveNumber(size.warn_kb, 'warn_kb');
      if (size.fail_kb !== undefined) config.plan.task_size.fail_kb = positiveNumber(size.fail_kb, 'fail_kb');
    }
    if (plan.rewrite_attempts !== undefined) {
      const n = plan.rewrite_attempts;
      if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) {
        throw new ConfigError('rewrite_attempts must be a positive integer');
      }
      config.plan.rewrite_attempts = n;
    }
  }

  if (data.work !== undefined) {
    const work = requireMap(data.work, 'work');
    checkKeys(work, ['commit_per_task'], 'work: ');
    if (work.commit_per_task !== undefined) {
      if (typeof work.commit_per_task !== 'boolean') throw new ConfigError('commit_per_task must be a boolean');
      config.work.commit_per_task = work.commit_per_task;
    }
  }

  if (data.context_monitor !== undefined) {
    const monitor = requireMap(data.context_monitor, 'context_monitor');
    checkKeys(monitor, ['warn_at'], 'context_monitor: ');
    if (monitor.warn_at !== undefined) {
      const w = monitor.warn_at;
      if (typeof w !== 'number' || w <= 0 || w > 1) throw new ConfigError('warn_at must be a number in (0, 1]');
      config.context_monitor.warn_at = w;
    }
  }

  if (data.hooks !== undefined) config.hooks = mergeHooks(data.hooks, config.hooks);
  if (data.knowledge !== undefined) config.knowledge = mergeKnowledge(data.knowledge, config.knowledge);

  if (config.plan.task_size.warn_kb > config.plan.task_size.fail_kb) {
    throw new ConfigError(
      `warn_kb (${config.plan.task_size.warn_kb}) must not exceed fail_kb (${config.plan.task_size.fail_kb})`,
    );
  }
  return config;
}

export function loadConfig(projectRoot: string): NewtonConfig {
  const path = configFile(projectRoot);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return defaultConfig();
    throw new ConfigError(`cannot read ${path}: ${(e as Error).message}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new ConfigError(`invalid JSON: ${(e as Error).message}`);
  }
  return mergeConfig(requireMap(data as JsonValue, 'root'));
}
