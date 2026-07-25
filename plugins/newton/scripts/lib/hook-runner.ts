import { spawnSync } from 'node:child_process';
import type { HookEntry, OverviewFrontmatter } from './types.ts';
import type { NewtonConfig } from './config.ts';

export const HOOK_POINTS = ['before_plan', 'after_plan', 'before_work', 'after_work'] as const;
export type HookPoint = (typeof HOOK_POINTS)[number];
export type Tier = 'global' | 'plan';
export type HookKind = 'script' | 'skill';

export interface MergedHook {
  uses: string; tier: Tier; kind: HookKind; target: string; continue_on_error: boolean;
}
export interface HookResult {
  uses: string; tier: Tier; kind: HookKind; executed: boolean;
  exitCode?: number; stdout?: string; stderr?: string;
}
export interface RunHooksResult {
  point: HookPoint; aborted: boolean;
  abortedAt?: { uses: string; tier: Tier; exitCode: number };
  results: HookResult[];
}

export function parseUses(uses: string): { kind: HookKind; target: string } {
  const sep = uses.indexOf(':');
  const kind = uses.slice(0, sep);
  const target = uses.slice(sep + 1);
  if (kind !== 'script' && kind !== 'skill') {
    throw new Error(`hook-runner: unknown hook kind "${kind}" in "${uses}"`);
  }
  return { kind, target };
}

export function mergeHooks(point: HookPoint, config: NewtonConfig, overview: OverviewFrontmatter): MergedHook[] {
  const tiered: Array<[HookEntry, Tier]> = [
    ...config.hooks[point].map((e): [HookEntry, Tier] => [e, 'global']),
    ...overview.hooks[point].map((e): [HookEntry, Tier] => [e, 'plan']),
  ];
  return tiered.map(([entry, tier]) => {
    const { kind, target } = parseUses(entry.uses);
    return { uses: entry.uses, tier, kind, target, continue_on_error: entry.continue_on_error };
  });
}

export function runHooks(point: HookPoint, config: NewtonConfig, overview: OverviewFrontmatter, cwd: string): RunHooksResult {
  const merged = mergeHooks(point, config, overview);
  const gates = point.startsWith('before_');
  const results: HookResult[] = [];
  for (const hook of merged) {
    if (hook.kind === 'skill') {
      results.push({ uses: hook.uses, tier: hook.tier, kind: 'skill', executed: false });
      continue;
    }
    const proc = spawnSync(hook.target, { cwd, shell: true, encoding: 'utf8' });
    const exitCode = proc.status ?? 1;
    results.push({ uses: hook.uses, tier: hook.tier, kind: 'script', executed: true, exitCode, stdout: proc.stdout, stderr: proc.stderr });
    if (gates && exitCode !== 0) {
      return { point, aborted: true, abortedAt: { uses: hook.uses, tier: hook.tier, exitCode }, results };
    }
  }
  return { point, aborted: false, results };
}
