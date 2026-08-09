import { readFileSync } from 'node:fs';
import { SpawnGhRunner, type GhRunner } from './lib/gh.ts';
import {
  REVIEW_THREADS_QUERY, RESOLVE_REVIEW_THREAD_MUTATION,
  parseThreads, isResolvable, ThreadsParseError, type ReviewThread,
} from './lib/threads.ts';

function fail(message: string, code: number): number {
  process.stderr.write(`resolve-threads: ${message}\n`);
  return code;
}

/** 0 when argv is exactly ['--confirm']; otherwise the exit code (2 usage, 1 refusal) after writing stderr. */
function checkArgv(argv: string[]): number {
  if (argv.length > 1 || argv.some((a) => a !== '--confirm')) return fail('usage: resolve-threads.ts --confirm (reads aggregate.ts JSON on stdin)', 2);
  if (!argv.includes('--confirm')) return fail('refusing to run without --confirm; this mutates GitHub review threads', 1);
  return 0;
}

function readToResolve(stdinText: string): string[] {
  const parsed = JSON.parse(stdinText) as { toResolve?: unknown };
  if (!Array.isArray(parsed.toResolve) || !parsed.toResolve.every((v) => typeof v === 'string')) {
    throw new Error('expected a "toResolve" array of fingerprint strings on stdin');
  }
  return parsed.toResolve;
}

function parseRepoView(stdout: string): { owner: string; repo: string } {
  const parsed = JSON.parse(stdout) as { owner?: { login?: unknown }; name?: unknown };
  const owner = parsed.owner?.login;
  if (typeof owner !== 'string' || typeof parsed.name !== 'string') {
    throw new Error('gh repo view returned an unexpected shape');
  }
  return { owner, repo: parsed.name };
}

function parsePrNumber(stdout: string): number {
  const parsed = JSON.parse(stdout) as { number?: unknown };
  if (typeof parsed.number !== 'number') throw new Error('gh pr view returned an unexpected shape');
  return parsed.number;
}

export function main(argv: string[], stdinText: string, runner: GhRunner = new SpawnGhRunner()): number {
  const argvCode = checkArgv(argv);
  if (argvCode !== 0) return argvCode;

  let toResolve: string[];
  try {
    toResolve = readToResolve(stdinText);
  } catch (e) {
    return fail((e as Error).message, 1);
  }
  if (toResolve.length === 0) {
    process.stdout.write(`${JSON.stringify({ resolved: 0 })}\n`);
    return 0;
  }
  const staleFingerprints = new Set(toResolve);

  const repoResult = runner.run(['repo', 'view', '--json', 'owner,name']);
  if (repoResult.code !== 0) return fail(`gh repo view failed: ${repoResult.stderr}`, 1);
  let owner: string, repo: string;
  try {
    ({ owner, repo } = parseRepoView(repoResult.stdout));
  } catch (e) {
    return fail((e as Error).message, 1);
  }

  const prResult = runner.run(['pr', 'view', '--json', 'number']);
  if (prResult.code !== 0) return fail(`gh pr view failed: ${prResult.stderr}`, 1);
  let prNumber: number;
  try {
    prNumber = parsePrNumber(prResult.stdout);
  } catch (e) {
    return fail((e as Error).message, 1);
  }

  const userResult = runner.run(['api', 'user', '--jq', '.login']);
  if (userResult.code !== 0) return fail(`gh api user failed: ${userResult.stderr}`, 1);
  const selfLogin = userResult.stdout.trim();

  const threadsResult = runner.run(['api', 'graphql', '-f', `query=${REVIEW_THREADS_QUERY}`, '-f', `owner=${owner}`, '-f', `repo=${repo}`, '-F', `number=${prNumber}`]);
  if (threadsResult.code !== 0) return fail(`gh api graphql (fetch threads) failed: ${threadsResult.stderr}`, 1);

  let threads: ReviewThread[];
  try {
    threads = parseThreads(JSON.parse(threadsResult.stdout));
  } catch (e) {
    if (e instanceof ThreadsParseError || e instanceof SyntaxError) return fail((e as Error).message, 1);
    throw e;
  }

  const resolvable = threads.filter((t) => isResolvable(t, staleFingerprints, selfLogin));
  let resolved = 0;
  for (const thread of resolvable) {
    const mutation = runner.run(['api', 'graphql', '-f', `query=${RESOLVE_REVIEW_THREAD_MUTATION}`, '-f', `threadId=${thread.id}`]);
    if (mutation.code === 0) resolved += 1;
    else process.stderr.write(`resolve-threads: failed to resolve thread ${thread.id}: ${mutation.stderr}\n`);
  }
  process.stdout.write(`${JSON.stringify({ resolved })}\n`);
  return resolved === resolvable.length ? 0 : 1;
}

if (import.meta.main) {
  // Gate argv before readFileSync(0): a bad invocation must exit without
  // reading stdin, which would block forever when nothing is piped in.
  const argv = process.argv.slice(2);
  const argvCode = checkArgv(argv);
  process.exit(argvCode !== 0 ? argvCode : main(argv, readFileSync(0, 'utf8')));
}
