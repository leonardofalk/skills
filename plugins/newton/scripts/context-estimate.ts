import { statSync } from 'node:fs';
import { loadConfig } from './lib/config.ts';

export const ASSUMED_CONTEXT_WINDOW_TOKENS = 200000;
export const BYTES_PER_TOKEN_ESTIMATE = 4;

export interface ContextEstimate { estimatedTokens: number; ratio: number; warn: boolean }

export function estimateTranscript(transcriptPath: string, warnAt: number): ContextEstimate {
  const bytes = statSync(transcriptPath).size;
  const estimatedTokens = Math.round(bytes / BYTES_PER_TOKEN_ESTIMATE);
  const ratio = estimatedTokens / ASSUMED_CONTEXT_WINDOW_TOKENS;
  return { estimatedTokens, ratio, warn: ratio >= warnAt };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

interface HookPayload { transcript_path?: string; cwd?: string }

export async function main(): Promise<number> {
  try {
    const payload = JSON.parse(await readStdin()) as HookPayload;
    if (typeof payload.transcript_path !== 'string') return 0;
    const config = loadConfig(typeof payload.cwd === 'string' ? payload.cwd : process.cwd());
    const est = estimateTranscript(payload.transcript_path, config.context_monitor.warn_at);
    if (est.warn) {
      const pct = Math.round(est.ratio * 100);
      const message = `newton: estimated context usage ~${pct}% (${est.estimatedTokens} of an assumed ${ASSUMED_CONTEXT_WINDOW_TOKENS}-token window). Consider wrapping up or splitting the work.`;
      process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
    }
    return 0;
  } catch (e) {
    // Advisory hook: never break the session, but never swallow silently either.
    process.stderr.write(`newton context-estimate (advisory): ${(e as Error).message}\n`);
    return 0;
  }
}

if (import.meta.main) {
  main().then((code) => process.exit(code));
}
