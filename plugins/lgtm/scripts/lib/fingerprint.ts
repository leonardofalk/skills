import { createHash } from 'node:crypto';
import type { Finding } from './types.ts';

const FINGERPRINT_LENGTH = 12;
const MARKER_PATTERN = /<!-- lgtm:v1:([0-9a-f]{12}) -->/g;

/** Lowercase, collapse whitespace, unwrap backtick code spans (keep
 *  their text) so trivial rewording does not change the fingerprint. */
function normalizeMessage(message: string): string {
  return message
    .replace(/`([^`]*)`/g, '$1')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Stable identity for a finding across re-runs. Excludes `line`
 * (decision 13) and `severity` (a re-scored severity is still the
 * same finding). JSON.stringify keeps the three fields from running
 * together at their boundaries (path "a" + message "bc" cannot
 * collide with path "ab" + "c").
 */
export function fingerprint(finding: Finding): string {
  const payload = JSON.stringify({
    criterion: finding.criterion,
    path: finding.path,
    message: normalizeMessage(finding.message),
  });
  return createHash('sha256').update(payload).digest('hex').slice(0, FINGERPRINT_LENGTH);
}

/** Wraps a fingerprint in the HTML comment GitHub renders as nothing. */
export function marker(fp: string): string {
  return `<!-- lgtm:v1:${fp} -->`;
}

/** Extracts every v1 fingerprint marker from a comment body. */
export function parseMarkers(body: string): string[] {
  return Array.from(body.matchAll(MARKER_PATTERN), (m) => m[1]);
}
