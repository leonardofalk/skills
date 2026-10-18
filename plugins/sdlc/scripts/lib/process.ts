import { spawnSync } from 'node:child_process';
import { requireThat } from './contracts.ts';

export interface Result { status: number; stdout: string; stderr: string }
export type Runner = (command: string, args: string[], cwd: string) => Result;

export const processRunner: Runner = (command, args, cwd) => {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', shell: false, timeout: 120_000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' } });
  return { status: result.error ? 1 : (result.status ?? 1), stdout: result.stdout ?? '', stderr: result.error ? result.error.message : (result.stderr ?? '') };
};

export function output(runner: Runner, command: string, args: string[], cwd: string): string {
  const result = runner(command, args, cwd);
  requireThat(result.status === 0, `${command} failed: ${result.stderr.trim() || `exit ${result.status}`}`);
  return result.stdout.trim();
}
