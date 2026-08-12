import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFallbackAggregate, isSelfApprovalRejection } from './lib/review-fallback.ts';

const SELF_DIR = dirname(fileURLToPath(import.meta.url));
// plugins/synapse and plugins/lgtm are siblings under plugins/ (Decision 1); subprocess only, never imported.
const LGTM_SUBMIT_REVIEW_PATH = resolve(SELF_DIR, '../../lgtm/scripts/submit-review.ts');

interface CliArgs {
  pr: number;
  aggregatePath: string;
  diffPath: string;
}

export function parseCliArgs(argv: string[]): CliArgs {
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

export interface SubmitReviewResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type SubmitReviewRunner = (pr: number, aggregatePath: string, diffPath: string) => Promise<SubmitReviewResult>;

export const defaultSubmitReviewRunner: SubmitReviewRunner = (pr, aggregatePath, diffPath) =>
  new Promise((resolvePromise) => {
    const child = spawn(
      'node',
      [LGTM_SUBMIT_REVIEW_PATH, '--pr', String(pr), '--aggregate', aggregatePath, '--diff', diffPath],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', (err) => resolvePromise({ code: 1, stdout, stderr: String(err) }));
    child.on('close', (code) => resolvePromise({ code: code ?? 1, stdout, stderr }));
  });

export async function main(
  argv: string[],
  runSubmitReview: SubmitReviewRunner = defaultSubmitReviewRunner,
): Promise<number> {
  let args: CliArgs;
  try {
    args = parseCliArgs(argv);
  } catch (err) {
    console.error(`self-review: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  const first = await runSubmitReview(args.pr, args.aggregatePath, args.diffPath);
  if (first.code === 0) {
    console.log(JSON.stringify({ ...JSON.parse(first.stdout), fallbackApplied: false }));
    return 0;
  }

  let originalAggregate: Record<string, unknown>;
  try {
    originalAggregate = JSON.parse(readFileSync(args.aggregatePath, 'utf8')) as Record<string, unknown>;
  } catch {
    console.error(`self-review: submit-review exited ${first.code}: ${first.stderr.trim()}`);
    return 2;
  }

  const canFallback = isSelfApprovalRejection(first.stderr) && originalAggregate.verdict !== 'COMMENT';
  if (!canFallback) {
    console.error(`self-review: submit-review exited ${first.code}: ${first.stderr.trim()}`);
    return 2;
  }

  const fallbackAggregate = buildFallbackAggregate(originalAggregate);
  const dir = mkdtempSync(join(tmpdir(), 'synapse-self-review-'));
  const fallbackPath = join(dir, 'aggregate-comment.json');
  writeFileSync(fallbackPath, JSON.stringify(fallbackAggregate));

  const retry = await runSubmitReview(args.pr, fallbackPath, args.diffPath);
  if (retry.code !== 0) {
    console.error(`self-review: fallback submit-review exited ${retry.code}: ${retry.stderr.trim()}`);
    return 2;
  }
  console.log(JSON.stringify({ ...JSON.parse(retry.stdout), fallbackApplied: true }));
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
