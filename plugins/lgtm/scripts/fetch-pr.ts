import { SpawnGhRunner, type GhRunner } from './lib/gh.ts';
import { parseDiff, type FileDiff } from './lib/hunks.ts';
import { excludedCategory, type ExclusionCategory } from './lib/exclusions.ts';

export type OverflowTier = 'spec' | 'source' | 'test' | 'config';
export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export interface FetchPrFile extends FileDiff { status: FileStatus }
export interface ExcludedFile { path: string; category: ExclusionCategory }
export interface BudgetCandidate { file: FetchPrFile; block: string }

export interface FetchPrResult {
  pr: {
    number: number; title: string; body: string; url: string;
    baseRefName: string; headRefName: string; headRefOid: string;
  };
  files: FetchPrFile[];
  diffText: string;
  excluded: ExcludedFile[];
  truncated: string[];
  existingComments: string[];
}

export const DIFF_BYTE_CAP = 120_000;
const PR_VIEW_FIELDS = 'number,title,body,url,baseRefName,headRefName,headRefOid';
// Same zero-width split as 004's parseDiff: concatenating blocks reconstructs the input byte-for-byte.
const DIFF_BLOCK_SPLIT = /(?=^diff --git )/m;

// Segment sets, not matchesGlob: minimatch's dot rule would make `**` skip `.newton`-style dirs.
const SPEC_DIR_SEGMENTS = new Set(['spec', 'specs', 'rfc', 'rfcs', 'adr', 'adrs', 'design', 'requirements']);
const TEST_DIR_SEGMENTS = new Set(['test', 'tests', '__tests__']);
const SPEC_BASENAME_RE = /^spec(ification)?\.md$/i;
const TEST_BASENAME_RE = /\.(test|spec)\.[^.]+$/i;
const CONFIG_BASENAME_RE = /\.(json|ya?ml|toml|mdx?)$/i;
const TIER_RANK: Record<OverflowTier, number> = { spec: 0, source: 1, test: 2, config: 3 };

export function overflowTier(path: string): OverflowTier {
  const segments = path.split('/');
  const basename = segments[segments.length - 1];
  const dirs = segments.slice(0, -1).map((d) => d.toLowerCase());
  if (dirs.some((d) => SPEC_DIR_SEGMENTS.has(d)) || SPEC_BASENAME_RE.test(basename)) return 'spec';
  if (dirs.some((d) => TEST_DIR_SEGMENTS.has(d)) || TEST_BASENAME_RE.test(basename)) return 'test';
  if (segments[0] === '.github' || CONFIG_BASENAME_RE.test(basename)) return 'config';
  return 'source';
}

/**
 * Strict drop order (overview Decision 15): sort by tier then path, accumulate
 * file.sizeBytes (004's per-block byte count; block is carried only to rebuild
 * diffText), and cut at the first candidate that would cross the cap - it and
 * everything after it is truncated. No greedy backfill.
 */
export function applyBudget(
  candidates: BudgetCandidate[],
  capBytes: number = DIFF_BYTE_CAP,
): { kept: FetchPrFile[]; diffText: string; truncated: string[] } {
  const ordered = [...candidates].sort(
    (a, b) =>
      TIER_RANK[overflowTier(a.file.path)] - TIER_RANK[overflowTier(b.file.path)] ||
      a.file.path.localeCompare(b.file.path),
  );
  let total = 0;
  let cut = ordered.length;
  for (let i = 0; i < ordered.length; i += 1) {
    if (total + ordered[i].file.sizeBytes > capBytes) {
      cut = i;
      break;
    }
    total += ordered[i].file.sizeBytes;
  }
  const kept = ordered.slice(0, cut);
  return {
    kept: kept.map((c) => c.file),
    diffText: kept.map((c) => c.block).join(''),
    truncated: ordered.slice(cut).map((c) => c.file.path),
  };
}

function ghOrThrow(gh: GhRunner, args: string[], label: string): string {
  const result = gh.run(args);
  if (result.code !== 0) {
    throw new Error(`${label} failed (exit ${result.code}): ${result.stderr.trim()}`);
  }
  return result.stdout;
}

function parseCommentBodies(slurpedJson: string): string[] {
  const pages: unknown = JSON.parse(slurpedJson);
  if (!Array.isArray(pages)) throw new Error('gh api pulls comments returned non-array JSON');
  const bodies: string[] = [];
  for (const comment of pages.flat()) {
    const body = (comment as { body?: unknown }).body;
    if (typeof body === 'string') bodies.push(body);
  }
  return bodies;
}

/** Status from git's structural markers - never from hunk arithmetic. */
function fileStatus(block: string, parsed: FileDiff): FileStatus {
  if (parsed.oldPath !== null) return 'renamed';
  if (/^new file mode /m.test(block)) return 'added';
  if (/^deleted file mode /m.test(block)) return 'deleted';
  return 'modified';
}

export function fetchPr(prNumber: string, gh: GhRunner, capBytes: number = DIFF_BYTE_CAP): FetchPrResult {
  const prJson = ghOrThrow(gh, ['pr', 'view', prNumber, '--json', PR_VIEW_FIELDS], 'gh pr view');
  const pr = JSON.parse(prJson) as FetchPrResult['pr'];
  if (typeof pr?.number !== 'number' || typeof pr?.headRefOid !== 'string') {
    throw new Error('gh pr view returned unexpected JSON (missing number/headRefOid)');
  }
  const raw = ghOrThrow(gh, ['pr', 'diff', prNumber], 'gh pr diff');
  const commentsJson = ghOrThrow(
    gh,
    ['api', `repos/{owner}/{repo}/pulls/${prNumber}/comments`, '--paginate', '--slurp'],
    'gh api pulls comments',
  );
  const existingComments = parseCommentBodies(commentsJson);

  const blocks = raw.split(DIFF_BLOCK_SPLIT).filter((b) => b.startsWith('diff --git '));
  const parsedFiles = parseDiff(raw);
  if (blocks.length !== parsedFiles.length) {
    throw new Error(`internal: ${blocks.length} raw diff blocks but ${parsedFiles.length} parsed files`);
  }

  const excluded: ExcludedFile[] = [];
  const candidates: BudgetCandidate[] = [];
  for (let i = 0; i < parsedFiles.length; i += 1) {
    const parsed = parsedFiles[i];
    const category = excludedCategory(parsed.path, parsed.isBinary);
    if (category !== null) {
      excluded.push({ path: parsed.path, category });
      continue;
    }
    candidates.push({ file: { ...parsed, status: fileStatus(blocks[i], parsed) }, block: blocks[i] });
  }

  const { kept, diffText, truncated } = applyBudget(candidates, capBytes);
  return {
    pr,
    files: kept,
    diffText,
    excluded: [...excluded].sort((a, b) => a.path.localeCompare(b.path)),
    truncated,
    existingComments,
  };
}

export function runFetchPrCli(
  prNumber: string | undefined,
  gh: GhRunner,
  capBytes: number = DIFF_BYTE_CAP,
): number {
  if (prNumber === undefined || prNumber.trim() === '') {
    process.stderr.write('usage: node scripts/fetch-pr.ts <pr-number>\n');
    return 1;
  }
  try {
    const result = fetchPr(prNumber, gh, capBytes);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.truncated.length > 0) {
      process.stderr.write(
        `fetch-pr: ${result.truncated.length} file(s) dropped by the ${capBytes}-byte post-exclusion diff budget; downstream marks them unverified, which blocks approval.\n`,
      );
    }
    return 0;
  } catch (error) {
    process.stderr.write(`fetch-pr: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (import.meta.main) process.exit(runFetchPrCli(process.argv[2], new SpawnGhRunner()));
