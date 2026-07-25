import { existsSync, rmSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { guardrailScriptsDir } from './paths.ts';
import type { HookEntry } from './types.ts';

export class GuardrailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuardrailError';
  }
}

export interface MissingGuardrail {
  uses: string;
  scriptPath: string;
  check: string;
}

const SCRIPT_PREFIX = 'script:';

function insideDir(dir: string, target: string): boolean {
  const rel = relative(dir, target);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

export function findMissingGuardrails(
  projectRoot: string,
  planSlug: string,
  hooks: readonly HookEntry[],
): MissingGuardrail[] {
  const dir = guardrailScriptsDir(projectRoot, planSlug);
  const missing: MissingGuardrail[] = [];
  for (const hook of hooks) {
    if (!hook.uses.startsWith(SCRIPT_PREFIX)) continue;
    const scriptPath = resolve(projectRoot, hook.uses.slice(SCRIPT_PREFIX.length));
    if (!insideDir(dir, scriptPath)) continue;
    if (existsSync(scriptPath)) continue;
    if (hook.check === undefined || hook.check.trim() === '') {
      throw new GuardrailError(
        `guard-rail hook "${hook.uses}" is missing at ${scriptPath} but has no "check:" line to regenerate from`,
      );
    }
    missing.push({ uses: hook.uses, scriptPath, check: hook.check });
  }
  return missing;
}

export function cleanupGuardrailScripts(projectRoot: string, planSlug: string): void {
  rmSync(guardrailScriptsDir(projectRoot, planSlug), { recursive: true, force: true });
}
