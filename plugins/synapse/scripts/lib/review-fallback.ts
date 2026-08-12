const SELF_APPROVAL_SUBSTRING = 'Can not approve your own pull request';

/**
 * True when stderr indicates GitHub rejected the review because it came
 * from the same identity that opened the PR (HTTP 422, Decision 13).
 * Matches the verbatim substring GitHub itself returns.
 */
export function isSelfApprovalRejection(stderr: string): boolean {
  return stderr.includes(SELF_APPROVAL_SUBSTRING);
}

/**
 * Returns a shallow copy of `aggregate` with `verdict` overwritten to
 * "COMMENT". Treats the input as an unknown-shaped record — never imports
 * lgtm's AggregateOutput type, only reads/writes the `verdict` key by
 * name. Pure — no file I/O, no subprocess spawning.
 */
export function buildFallbackAggregate(aggregate: Record<string, unknown>): Record<string, unknown> {
  return { ...aggregate, verdict: 'COMMENT' };
}
