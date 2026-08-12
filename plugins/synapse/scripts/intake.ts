import { resolveOne, defaultGhRunner, type GhRunner } from './lib/github-issue.ts';
import { resolveMany } from './lib/github-query.ts';
import { runPreflightChecks } from './preflight.ts';
import type { DemandItem, DemandSource } from './lib/types.ts';

export interface IntakeResult {
  items: DemandItem[];
}

const BARE_NUMBER_RE = /^\d+$/;
const OWNER_REPO_HASH_RE = /^[\w.-]+\/[\w.-]+#\d+$/;
const ISSUE_URL_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+\/?$/;

function isSingleIssueRef(input: string): boolean {
  const trimmed = input.trim();
  return BARE_NUMBER_RE.test(trimmed) || OWNER_REPO_HASH_RE.test(trimmed) || ISSUE_URL_RE.test(trimmed);
}

/**
 * Gates on Decision 14's branch-protection preflight, then resolves `input`
 * into one or more DemandItems: a single issue reference (bare number,
 * "owner/repo#N", or a github.com issue URL) via resolveOne, or a GitHub
 * search query via resolveMany. Threading the same `gh` runner into
 * runPreflightChecks and both adapters is what makes runPreflightChecks
 * swappable in tests -- there is no separate injection point for it.
 */
export async function runIntake(input: string, gh?: GhRunner): Promise<IntakeResult> {
  const preflight = await runPreflightChecks(gh);
  if (!preflight.ok) {
    throw new Error(preflight.message);
  }

  const demandSource: DemandSource = {
    resolveOne: (ref) => resolveOne(ref, gh),
    resolveMany: (query) => resolveMany(query, gh),
  };

  if (isSingleIssueRef(input)) {
    const item = await demandSource.resolveOne(input);
    return { items: [item] };
  }
  const items = await demandSource.resolveMany(input);
  return { items };
}

export async function main(argv: string[], gh: GhRunner = defaultGhRunner): Promise<number> {
  const input = argv[0];
  try {
    if (typeof input !== 'string' || input.trim() === '') {
      throw new Error('synapse: intake requires an issue reference or search query as the first argument');
    }
    const result = await runIntake(input, gh);
    process.stdout.write(`${JSON.stringify({ items: result.items }, null, 2)}\n`);
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${message}\n`);
    return 1;
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
