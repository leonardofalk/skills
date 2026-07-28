import { join } from 'node:path';

/** Name of the single Newton-owned directory at a project's root. */
export const NEWTON_DIR = '.newton';

/** Tracked plan root: `.newton/specs`. */
export function specsDir(projectRoot: string): string {
  return join(projectRoot, NEWTON_DIR, 'specs');
}

/** Tracked settings + global hooks file: `.newton/config.json`. */
export function configFile(projectRoot: string): string {
  return join(projectRoot, NEWTON_DIR, 'config.json');
}

/** Gitignored guard-rail scripts for one plan: `.newton/tmp/scripts/<planSlug>`. */
export function guardrailScriptsDir(projectRoot: string, planSlug: string): string {
  return join(projectRoot, NEWTON_DIR, 'tmp', 'scripts', planSlug);
}

/** Gitignored knowledge index: `.newton/db/knowledge.sqlite`. */
export function knowledgeDbPath(projectRoot: string): string {
  return join(projectRoot, NEWTON_DIR, 'db', 'knowledge.sqlite');
}

/** Project-root `.gitignore`, patched (not owned) by Newton — lives outside `.newton/`. */
export function gitignoreFile(projectRoot: string): string {
  return join(projectRoot, '.gitignore');
}
