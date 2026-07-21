import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
import { loadConfig, ConfigError } from './lib/config.ts';
import { lintPlan } from './lib/lint.ts';
import { checkPrerequisites } from './lib/prerequisites.ts';

const USAGE = 'usage: lint-plan.ts <plan-dir> [--root <project-root>]\n';

export function main(argv: string[]): number {
  let root = process.cwd();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') {
      const value = argv[i + 1];
      if (value === undefined) {
        process.stderr.write(USAGE);
        return 2;
      }
      root = value;
      i += 1;
    } else {
      positional.push(argv[i]);
    }
  }
  const [dir, ...extra] = positional;
  if (dir === undefined || extra.length > 0) {
    process.stderr.write(USAGE);
    return 2;
  }
  try {
    const plan = loadPlanDir(dir);
    const findings = [...lintPlan(plan, loadConfig(root)), ...checkPrerequisites(plan, root)];
    for (const f of findings) process.stdout.write(`${f.severity}: ${f.file}: ${f.message}\n`);
    const errors = findings.filter((f) => f.severity === 'error').length;
    if (errors > 0) {
      process.stderr.write(`plan lint: ${errors} error(s)\n`);
      return 1;
    }
    process.stdout.write('plan lint: OK\n');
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
