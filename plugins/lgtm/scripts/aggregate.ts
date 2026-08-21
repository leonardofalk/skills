import { readFileSync } from 'node:fs';
import { SUPPORTED_LOCALES, type Locale } from './lib/invocation.ts';
import { fingerprint, legacyFingerprint, parseFindingMarkers } from './lib/fingerprint.ts';
import { resolveOverlaps, suppressPosted } from './lib/dedupe.ts';
import { decideVerdict, scoreCriterion, totalScore } from './lib/score.ts';
import { CRITERIA, SEVERITIES, type AgentResult, type Criterion, type Finding, type Severity } from './lib/types.ts';

const SEVERITY_RANK: Record<Severity, number> = { critical: 3, high: 2, medium: 1, low: 0 };
const SIDES = ['LEFT', 'RIGHT'] as const;

export interface AggregateInput{results:AgentResult[];existingComments:string[];unverifiedCount:number;locale:Locale}
export interface AggregateOutput{locale:Locale;perCriterion:Record<Criterion,number>;total:number;verdict:'APPROVE'|'COMMENT';unverified:number;toPost:Finding[];overflow:Finding[];toResolve:string[]}

export class AggregateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AggregateError';
  }
}

const isRecord=(value:unknown):value is Record<string, unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value);
const isCriterion=(value:unknown):value is Criterion=>typeof value==='string'&&CRITERIA.includes(value as Criterion);
const isSeverity=(value:unknown):value is Severity=>typeof value==='string'&&SEVERITIES.includes(value as Severity);
const isFinding=(value:unknown):value is Finding=>isRecord(value)&&isCriterion(value.criterion)&&isSeverity(value.severity)&&typeof value.path==='string'&&Number.isInteger(value.line)&&typeof value.side==='string'&&SIDES.includes(value.side as 'LEFT'|'RIGHT')&&typeof value.message==='string';
const isQuestion=(value:unknown):boolean=>isRecord(value)&&typeof value.id==='string'&&typeof value.text==='string'&&Array.isArray(value.blocks)&&value.blocks.every(block=>typeof block==='string');
const isAgentResult=(value:unknown):value is AgentResult=>isRecord(value)&&isCriterion(value.criterion)&&Array.isArray(value.findings)&&value.findings.every(isFinding)&&Array.isArray(value.questions)&&value.questions.every(isQuestion);

function assertInput(input: AggregateInput): void {
  if (!isRecord(input) || !Array.isArray(input.results) || !input.results.every(isAgentResult)) {
    throw new AggregateError('results must be an array of AgentResult');
  }
  if (!Array.isArray(input.existingComments) || !input.existingComments.every(comment=>typeof comment==='string')) {
    throw new AggregateError('existingComments must be an array of comment body strings');
  }
  if (!Number.isInteger(input.unverifiedCount) || input.unverifiedCount < 0) {
    throw new AggregateError('unverifiedCount must be a non-negative integer');
  }
  if (!SUPPORTED_LOCALES.includes(input.locale)) throw new AggregateError('locale must be supported');
}

export function buildAggregate(input: AggregateInput): AggregateOutput {
  assertInput(input);
  const crossCriterionDeduped=resolveOverlaps(input.results.flatMap(x=>x.findings));
  const perCriterion=Object.fromEntries(CRITERIA.map(x=>[x,scoreCriterion(x,crossCriterionDeduped)])) as Record<Criterion,number>;
  const total=totalScore(perCriterion),verdict=decideVerdict(total,crossCriterionDeduped,input.unverifiedCount);

  const parsedMarkers=input.existingComments.flatMap(parseFindingMarkers);
  const toPost=[...suppressPosted(input.locale,crossCriterionDeduped,parsedMarkers)]
    .sort((a,b)=>SEVERITY_RANK[b.severity]-SEVERITY_RANK[a.severity]);

  const relevantPosted = parsedMarkers.filter((item) =>
    item.version === 'v1' || item.locale === input.locale);
  const postedFingerprints = new Set(relevantPosted.map(({ fingerprint: value }) => value));
  const stillPresent = new Set(crossCriterionDeduped.flatMap((findingValue) => [
    legacyFingerprint(findingValue), fingerprint(input.locale, findingValue),
  ]));
  const toResolve = [...postedFingerprints].filter((value) => !stillPresent.has(value));

  return {
    locale: input.locale,
    perCriterion,
    total,
    verdict,
    unverified: input.unverifiedCount,
    toPost,
    overflow: [],
    toResolve,
  };
}

export function main(argv: string[]): number {
  const [inputPath, ...rest] = argv;
  if (inputPath === undefined || rest.length > 0) {
    process.stderr.write('usage: aggregate.ts <input-json-path>\n');
    return 2;
  }
  try {
    const output = buildAggregate(JSON.parse(readFileSync(inputPath, 'utf8')) as AggregateInput);
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    return 0;
  } catch {
    process.stderr.write('invalid aggregate input\n');
    return 1;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
