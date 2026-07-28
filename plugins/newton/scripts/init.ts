import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { defaultConfig } from './lib/config.ts';
import { configFile, gitignoreFile } from './lib/paths.ts';

const CONFIG_LABEL = '.newton/config.json';
const GITIGNORE_LABEL = '.gitignore';
const GITIGNORE_LINES = ['.newton/**', '!.newton/config.json'];

export interface InitOutcome {
  ok: boolean;
  message: string;
}

/** Appends any of GITIGNORE_LINES missing from `.gitignore`; returns how many were added (0 = no-op). */
function patchGitignore(projectRoot: string): number {
  const path = gitignoreFile(projectRoot);
  let existing = '';
  try {
    existing = readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  const lines = existing.length > 0 ? existing.split('\n') : [];
  const missing = GITIGNORE_LINES.filter((line) => !lines.includes(line));
  if (missing.length === 0) return 0;
  let next = existing;
  if (next.length > 0 && !next.endsWith('\n')) next += '\n';
  next += `${missing.join('\n')}\n`;
  writeFileSync(path, next);
  return missing.length;
}

export function runInit(projectRoot: string): InitOutcome {
  const path = configFile(projectRoot);
  if (existsSync(path)) {
    return {
      ok: false,
      message: `newton: ${CONFIG_LABEL} already exists — refusing to overwrite. ` +
        'Edit it directly or delete it to re-init.',
    };
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(defaultConfig(), null, 2)}\n`);
  const added = patchGitignore(projectRoot);
  const gitignoreNote = added > 0
    ? `added ${added} gitignore line(s)`
    : `${GITIGNORE_LABEL} already had required lines`;
  return { ok: true, message: `newton: wrote ${CONFIG_LABEL}; ${gitignoreNote}.` };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}
interface InitPayload { cwd?: string }

export async function main(): Promise<number> {
  let projectRoot = process.cwd();
  try {
    const payload = JSON.parse(await readStdin()) as InitPayload;
    if (typeof payload.cwd === 'string') projectRoot = payload.cwd;
  } catch {
    // no usable payload: fall back to process.cwd()
  }
  const outcome = runInit(projectRoot);
  if (outcome.ok) {
    process.stdout.write(`${outcome.message}\n`);
    return 0;
  }
  process.stderr.write(`${outcome.message}\n`);
  return 1;
}

if (import.meta.main) {
  main().then((code) => process.exit(code));
}
