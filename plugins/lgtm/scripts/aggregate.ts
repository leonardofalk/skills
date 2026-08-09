import { readFileSync } from 'node:fs';
import { CRITERIA, type AgentResult, type Criterion, type Finding, type Severity } from './lib/types.ts';
import { decideVerdict, scoreCriterion, totalScore } from './lib/score.ts';
import { fingerprint, parseMarkers } from './lib/fingerprint.ts';
import { resolveOverlaps, suppressPosted } from './lib/dedupe.ts';

const INLINE_COMMENT_CAP = 25;

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 3,
  high: 2,
  medium: 1,
  low: 0,
};
const COMMENTABLE_FLOOR = SEVERITY_RANK.medium;

export interface AggregateInput {
  results: AgentResult[];
  existingComments: string[];
  unverifiedCount: number;
}

export interface AggregateOutput {
  perCriterion: Record<Criterion, number>;
  total: number;
  verdict: 'APPROVE' | 'COMMENT';
  unverified: number;
  toPost: Finding[];
  overflow: Finding[];
  toResolve: string[];
}

export class AggregateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AggregateError';
  }
}

function assertInput(input: AggregateInput): void {
  if (!Array.isArray(input.results)) throw new AggregateError('results must be an array of AgentResult');
  if (!Array.isArray(input.existingComments)) {
    throw new AggregateError('existingComments must be an array of comment body strings');
  }
  if (!Number.isInteger(input.unverifiedCount) || input.unverifiedCount < 0) {
    throw new AggregateError('unverifiedCount must be a non-negative integer');
  }
}

export function buildAggregate(input: AggregateInput): AggregateOutput {
  assertInput(input);
  const allFindings = input.results.flatMap((result) => result.findings);
  const crossCriterionDeduped = resolveOverlaps(allFindings);

  // Score/verdict run against the pre-suppression, cross-criterion-deduped set: a
  // finding that already has a live posted comment still affects scoring and can
  // still block APPROVE — see Interfaces "Pipeline order".
  const perCriterion = Object.fromEntries(
    CRITERIA.map((criterion) => [criterion, scoreCriterion(criterion, crossCriterionDeduped)]),
  ) as Record<Criterion, number>;
  const total = totalScore(perCriterion);
  const verdict = decideVerdict(total, crossCriterionDeduped, input.unverifiedCount);

  // Posted-fingerprint set derived here from raw comment bodies (task 5's
  // existingComments) via task 7's parseMarkers; a comment can carry more than one
  // marker, so this flatMaps, and the Set naturally dedupes repeats.
  const postedFingerprints = new Set(input.existingComments.flatMap(parseMarkers));
  // Comment selection runs against the post-suppression survivors only: a finding
  // with a live comment is never reposted, even though it still contributed to the
  // score above.
  const remaining = suppressPosted(crossCriterionDeduped, postedFingerprints);
  const commentable = remaining
    .filter((f) => SEVERITY_RANK[f.severity] >= COMMENTABLE_FLOOR)
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
  const toPost = commentable.slice(0, INLINE_COMMENT_CAP);
  const overflow = commentable.slice(INLINE_COMMENT_CAP);

  // toResolve uses the pre-suppression fingerprint set — see Interfaces "toResolve" note.
  const stillPresent = new Set(crossCriterionDeduped.map(fingerprint));
  const toResolve = Array.from(postedFingerprints).filter((fp) => !stillPresent.has(fp));

  return { perCriterion, total, verdict, unverified: input.unverifiedCount, toPost, overflow, toResolve };
}

export function main(argv: string[]): number {
  const [inputPath, ...rest] = argv;
  if (inputPath === undefined || rest.length > 0) {
    process.stderr.write('usage: aggregate.ts <input-json-path>\n');
    return 2;
  }
  try {
    const raw = readFileSync(inputPath, 'utf8');
    const output = buildAggregate(JSON.parse(raw) as AggregateInput);
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    return 0;
  } catch (e) {
    if (e instanceof AggregateError) {
      process.stderr.write(`${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
