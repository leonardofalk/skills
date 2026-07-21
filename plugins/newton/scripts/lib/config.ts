import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseYamlLite, YamlLiteError, type YamlMap, type YamlValue } from './yaml-lite.ts';

export interface KnowledgeConfig {
  roots: string[];
  exclude_dirs: string[];
  chunk_lines: number;
  chunk_overlap: number;
  default_top_k: number;
}

export interface NewtonConfig {
  plan: { task_size: { warn_kb: number; fail_kb: number }; rewrite_attempts: number };
  work: { commit_per_task: boolean };
  context_monitor: { warn_at: number };
  knowledge: KnowledgeConfig;
}

export const CONFIG_FILE = 'newton.yml';

export function defaultConfig(): NewtonConfig {
  return {
    plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 },
    work: { commit_per_task: true },
    context_monitor: { warn_at: 0.5 },
    knowledge: {
      roots: ['.'],
      exclude_dirs: ['node_modules', '.git', '.newton', 'dist', 'build'],
      chunk_lines: 60,
      chunk_overlap: 10,
      default_top_k: 8,
    },
  };
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(`${CONFIG_FILE}: ${message}`);
    this.name = 'ConfigError';
  }
}

function isMap(v: YamlValue | undefined): v is YamlMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requireMap(v: YamlValue, name: string): YamlMap {
  if (!isMap(v)) throw new ConfigError(`${name} must be a map`);
  return v;
}

function checkKeys(map: YamlMap, allowed: string[], where: string): void {
  for (const key of Object.keys(map)) {
    if (!allowed.includes(key)) {
      throw new ConfigError(`${where}unknown key "${key}"`);
    }
  }
}

function positiveNumber(v: YamlValue, name: string): number {
  if (typeof v !== 'number' || v <= 0) throw new ConfigError(`${name} must be a positive number`);
  return v;
}

function positiveInteger(v: YamlValue, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) {
    throw new ConfigError(`${name} must be a positive integer`);
  }
  return v;
}

function stringArray(v: YamlValue, name: string): string[] {
  if (!Array.isArray(v)) throw new ConfigError(`${name} must be an array of strings`);
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string') throw new ConfigError(`${name} entries must be strings`);
    out.push(item);
  }
  return out;
}

function mergeKnowledge(data: YamlValue, base: KnowledgeConfig): KnowledgeConfig {
  const knowledge = requireMap(data, 'knowledge');
  checkKeys(knowledge, ['roots', 'exclude_dirs', 'chunk_lines', 'chunk_overlap', 'default_top_k'], 'knowledge: ');
  const next: KnowledgeConfig = {
    roots: knowledge.roots !== undefined ? stringArray(knowledge.roots, 'knowledge.roots') : base.roots,
    exclude_dirs: knowledge.exclude_dirs !== undefined
      ? stringArray(knowledge.exclude_dirs, 'knowledge.exclude_dirs')
      : base.exclude_dirs,
    chunk_lines: knowledge.chunk_lines !== undefined
      ? positiveInteger(knowledge.chunk_lines, 'knowledge.chunk_lines')
      : base.chunk_lines,
    chunk_overlap: knowledge.chunk_overlap !== undefined
      ? positiveInteger(knowledge.chunk_overlap, 'knowledge.chunk_overlap')
      : base.chunk_overlap,
    default_top_k: knowledge.default_top_k !== undefined
      ? positiveInteger(knowledge.default_top_k, 'knowledge.default_top_k')
      : base.default_top_k,
  };
  if (next.roots.length === 0) {
    throw new ConfigError('knowledge.roots must not be empty');
  }
  if (next.chunk_overlap >= next.chunk_lines) {
    throw new ConfigError(
      `knowledge.chunk_overlap (${next.chunk_overlap}) must be less than knowledge.chunk_lines (${next.chunk_lines})`,
    );
  }
  return next;
}

export function mergeConfig(data: YamlMap): NewtonConfig {
  const config = defaultConfig();
  checkKeys(data, ['plan', 'work', 'context_monitor', 'knowledge'], '');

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

  if (data.knowledge !== undefined) {
    config.knowledge = mergeKnowledge(data.knowledge, config.knowledge);
  }

  if (config.plan.task_size.warn_kb > config.plan.task_size.fail_kb) {
    throw new ConfigError(
      `warn_kb (${config.plan.task_size.warn_kb}) must not exceed fail_kb (${config.plan.task_size.fail_kb})`,
    );
  }
  return config;
}

export function loadConfig(projectRoot: string): NewtonConfig {
  const path = join(projectRoot, CONFIG_FILE);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return defaultConfig();
    throw new ConfigError(`cannot read ${path}: ${(e as Error).message}`);
  }
  try {
    return mergeConfig(parseYamlLite(raw));
  } catch (e) {
    if (e instanceof YamlLiteError) throw new ConfigError(e.message);
    throw e;
  }
}
