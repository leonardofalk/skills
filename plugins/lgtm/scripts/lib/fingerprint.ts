import { createHash } from 'node:crypto';
import { SUPPORTED_LOCALES, type Locale } from './invocation.ts';
import type { Finding } from './types.ts';

const FINGERPRINT_PATTERN=/^[0-9a-f]{12}$/;
const FINDING_MARKER_PATTERN=/<!-- lgtm:(?:v1:([0-9a-f]{12})|v2:(pt-BR|en-US|es-AR):([0-9a-f]{12})) -->/g;
export interface ParsedFindingMarker{readonly version:'v1'|'v2';readonly locale:Locale|null;readonly fingerprint:string}
const identity=(f:Finding):object=>({criterion:f.criterion,path:f.path,message:f.message.replace(/`([^`]*)`/g,'$1').toLowerCase().replace(/\s+/g,' ').trim()});
const hash=(x:object):string=>createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0,12);
export const legacyFingerprint=(finding:Finding):string=>hash(identity(finding));

export function fingerprint(finding: Finding): string;
export function fingerprint(locale: Locale, finding: Finding): string;
export function fingerprint(localeOrFinding: Locale | Finding, findingValue?: Finding): string {
  if (typeof localeOrFinding !== 'string') {
    if (findingValue !== undefined) throw new TypeError('legacy fingerprint accepts one finding');
    return legacyFingerprint(localeOrFinding);
  }
  if (findingValue === undefined || !SUPPORTED_LOCALES.includes(localeOrFinding)) {
    throw new TypeError('fingerprint locale must be supported');
  }
  return hash({ locale: localeOrFinding, ...identity(findingValue) });
}

const assertFingerprint=(value:string):void=>{if(!FINGERPRINT_PATTERN.test(value))throw new TypeError('fingerprint must be 12 lowercase hex characters');};

export function marker(findingFingerprint: string): string;
export function marker(locale: Locale, findingFingerprint: string): string;
export function marker(localeOrFingerprint: Locale | string, findingFingerprint?: string): string {
  if (findingFingerprint === undefined) {
    assertFingerprint(localeOrFingerprint);
    return `<!-- lgtm:v1:${localeOrFingerprint} -->`;
  }
  if (!SUPPORTED_LOCALES.includes(localeOrFingerprint as Locale)) {
    throw new TypeError('marker locale must be supported');
  }
  assertFingerprint(findingFingerprint);
  return `<!-- lgtm:v2:${localeOrFingerprint}:${findingFingerprint} -->`;
}

export function parseFindingMarkers(body: string): ParsedFindingMarker[] {
  return Array.from(body.matchAll(FINDING_MARKER_PATTERN), (match): ParsedFindingMarker => {
    if (match[1] !== undefined) return { version: 'v1', locale: null, fingerprint: match[1] };
    return { version: 'v2', locale: match[2] as Locale, fingerprint: match[3] as string };
  });
}

export function parseMarkers(body:string):string[]{return parseFindingMarkers(body).filter(x=>x.version==='v1').map(x=>x.fingerprint);}
