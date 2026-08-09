import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDiff } from './lib/hunks.ts';
import { buildReviewPayload, type ReviewPayload } from './lib/review-payload.ts';
import type { AggregateOutput } from './aggregate.ts'; // type-only: never executes the CLI module

export interface GhResult { code: number; stdout: string; stderr: string }
export type GhRunner = (args: string[], stdin: string) => Promise<GhResult>;

export const defaultGhRunner: GhRunner = (args, stdin) =>
  new Promise((resolve) => {
    const child = spawn('gh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', (err) => resolve({ code: 1, stdout, stderr: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.end(stdin);
  });

export function parseCliArgs(argv: string[]): { pr: number; aggregatePath: string; diffPath: string } {
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key?.startsWith('--') || value === undefined) throw new Error(`unpaired argument: ${key ?? '(none)'}`);
    flags.set(key, value);
  }
  const pr = Number(flags.get('--pr'));
  const aggregatePath = flags.get('--aggregate');
  const diffPath = flags.get('--diff');
  if (!Number.isInteger(pr) || pr <= 0) throw new Error('--pr must be a positive integer');
  if (!aggregatePath) throw new Error('--aggregate <path> is required');
  if (!diffPath) throw new Error('--diff <path> is required');
  return { pr, aggregatePath, diffPath };
}

function readAggregate(path: string): AggregateOutput {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as AggregateOutput;
  const bad =
    !Array.isArray(parsed.toPost) || !Array.isArray(parsed.overflow) ||
    typeof parsed.verdict !== 'string' || typeof parsed.total !== 'number' ||
    typeof parsed.unverified !== 'number' || parsed.perCriterion === null ||
    typeof parsed.perCriterion !== 'object';
  if (bad) throw new Error(`${path}: not a serialized AggregateOutput`);
  return parsed;
}

export async function main(argv: string[], gh: GhRunner = defaultGhRunner): Promise<number> {
  let payload: ReviewPayload;
  let pr: number;
  let unanchoredCount: number;
  try {
    const opts = parseCliArgs(argv);
    pr = opts.pr;
    const aggregate = readAggregate(opts.aggregatePath);
    const built = buildReviewPayload(aggregate, parseDiff(readFileSync(opts.diffPath, 'utf8')));
    payload = built.payload;
    unanchoredCount = built.unanchored.length;
  } catch (err) {
    console.error(`submit-review: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
  const res = await gh(
    ['api', '--method', 'POST', `/repos/{owner}/{repo}/pulls/${pr}/reviews`, '--input', '-'],
    JSON.stringify(payload),
  );
  if (res.code !== 0) {
    console.error(`submit-review: gh exited ${res.code}: ${res.stderr.trim()}`);
    return 2;
  }
  const review = JSON.parse(res.stdout) as { id?: number; html_url?: string };
  console.log(JSON.stringify({
    event: payload.event,
    reviewId: review.id ?? null,
    htmlUrl: review.html_url ?? null,
    inlineCount: payload.comments?.length ?? 0,
    unanchoredCount,
  }));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2));
}
