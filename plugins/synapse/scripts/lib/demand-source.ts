import type { DemandItem } from './types.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

/**
 * DemandItem is always built from an external API response (a GitHub issue
 * or search result), never from data this plugin already controls, so it is
 * untrusted input at this module's boundary. isDemandItem checks that every
 * field is present and correctly typed before any downstream code treats
 * the value as a DemandItem.
 */
export function isDemandItem(value: unknown): value is DemandItem {
  if (!isRecord(value)) return false;
  return (
    typeof value.ref === 'string'
    && typeof value.title === 'string'
    && typeof value.body === 'string'
    && isStringArray(value.comments)
    && typeof value.url === 'string'
  );
}
