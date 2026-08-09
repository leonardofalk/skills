import type { Finding } from './types.ts';
import type { AggregateOutput } from '../aggregate.ts'; // type-only: never executes the CLI module
import { type FileDiff, isCommentable } from './hunks.ts';
import { fingerprint, marker } from './fingerprint.ts';
import { CRITERIA } from './types.ts';

export const DISCLOSURE =
  '**Automated review** — posted by the `lgtm` plugin; the verdict below was computed by script from agent findings, not typed by a human or a model.';

export interface ReviewComment { path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string }
export interface ReviewPayload { event: 'COMMENT' | 'APPROVE'; body: string; comments?: ReviewComment[] }
export interface PayloadResult { payload: ReviewPayload; unanchored: Finding[] }

export class PayloadError extends Error {}

const VALID_EVENTS: ReadonlySet<string> = new Set(['COMMENT', 'APPROVE']);

const findingListItem = (f: Finding): string =>
  `- **${f.severity}** \`${f.path}:${f.line}\` (${f.side}) — ${f.message} ${marker(fingerprint(f))}`;

const commentBody = (f: Finding): string =>
  `**${f.criterion} · ${f.severity}**\n\n${f.message}\n\n${marker(fingerprint(f))}`;

function section(title: string, findings: readonly Finding[]): string {
  if (findings.length === 0) return '';
  return `\n### ${title} (${findings.length})\n\n${findings.map(findingListItem).join('\n')}\n`;
}

function buildSummaryBody(aggregate: AggregateOutput, unanchored: readonly Finding[]): string {
  const rows = CRITERIA.map((c) => `| ${c} | ${aggregate.perCriterion[c]} |`).join('\n');
  const unverifiedNote =
    aggregate.unverified > 0
      ? `\n**${aggregate.unverified} item(s) unverified** — lgtm does not approve what it could not verify.\n`
      : '';
  return [
    DISCLOSURE,
    '',
    `## lgtm — ${aggregate.total}/100 — ${aggregate.verdict}`,
    '',
    '| Criterion | Score |',
    '| --- | --- |',
    rows,
    unverifiedNote,
    section('Findings beyond the inline-comment cap', aggregate.overflow),
    section('Findings that could not be anchored to the diff', unanchored),
  ].join('\n');
}

export function buildReviewPayload(aggregate: AggregateOutput, files: FileDiff[]): PayloadResult {
  if (!VALID_EVENTS.has(aggregate.verdict)) {
    throw new PayloadError(
      `refusing to build a review with verdict ${JSON.stringify(aggregate.verdict)}; only COMMENT and APPROVE exist`,
    );
  }
  const anchored: Finding[] = [];
  const unanchored: Finding[] = [];
  for (const f of aggregate.toPost) {
    (isCommentable(files, f.path, f.line, f.side) ? anchored : unanchored).push(f);
  }
  const comments = anchored.map((f) => ({ path: f.path, line: f.line, side: f.side, body: commentBody(f) }));
  const payload: ReviewPayload = {
    event: aggregate.verdict,
    body: buildSummaryBody(aggregate, unanchored),
    ...(comments.length > 0 ? { comments } : {}),
  };
  return { payload, unanchored };
}
