import { fingerprint, legacyFingerprint, type ParsedFindingMarker } from './fingerprint.ts';
import type { Locale } from './invocation.ts';
import { CRITERION_WEIGHTS, type Finding } from './types.ts';

const locationKey=(f:Finding):string=>`${f.path}:${f.line}:${f.side}`;

export function resolveOverlaps(findings: Finding[]): Finding[] {
  const maxWeight = new Map<string, number>();
  for(const finding of findings){
    const key=locationKey(finding),weight=CRITERION_WEIGHTS[finding.criterion];
    if(weight>(maxWeight.get(key)??-Infinity))maxWeight.set(key,weight);
  }
  return findings.filter(f=>CRITERION_WEIGHTS[f.criterion]===maxWeight.get(locationKey(f)));
}

export function suppressPosted(
  locale: Locale,
  findings: Finding[],
  postedMarkers: readonly ParsedFindingMarker[],
): Finding[] {
  const legacy=new Set(postedMarkers.filter(x=>x.version==='v1').map(x=>x.fingerprint));
  const localized=new Set(postedMarkers.filter(x=>x.version==='v2'&&x.locale===locale).map(x=>x.fingerprint));
  return findings.filter(f=>!legacy.has(legacyFingerprint(f))&&!localized.has(fingerprint(locale,f)));
}
