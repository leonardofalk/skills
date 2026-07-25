import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
import { loadConfig, ConfigError } from './lib/config.ts';
import { runHooks, HOOK_POINTS, type HookPoint } from './lib/hook-runner.ts';

const USAGE = 'usage: run-hooks.ts <plan-dir> <point> [--root <project-root>]\n';

function isHookPoint(v: string): v is HookPoint {
  return (HOOK_POINTS as readonly string[]).includes(v);
}

export function main(argv: string[]): number {
  let root = process.cwd();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') {
      const value = argv[i + 1];
      if (value === undefined) { process.stderr.write(USAGE); return 2; }
      root = value;
      i += 1;
    } else {
      positional.push(argv[i]);
    }
  }
  const [dir, point, ...extra] = positional;
  if (dir === undefined || point === undefined || extra.length > 0 || !isHookPoint(point)) {
    process.stderr.write(USAGE);
    return 2;
  }
  try {
    const plan = loadPlanDir(dir);
    const config = loadConfig(root);
    const result = runHooks(point, config, plan.overview, root);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.aborted && result.abortedAt) {
      const failing = result.results[result.results.length - 1];
      process.stderr.write(
        `run-hooks: ${point} aborted — ${result.abortedAt.tier} hook "${result.abortedAt.uses}" exited ${result.abortedAt.exitCode}\n${failing.stderr ?? ''}`,
      );
      return 1;
    }
    return 0;
  } catch (e) {
    if (e instanceof PlanValidationError || e instanceof ConfigError) {
      process.stderr.write(`${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
