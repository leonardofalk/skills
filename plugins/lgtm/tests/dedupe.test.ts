import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveOverlaps, suppressPosted } from '../scripts/lib/dedupe.ts';
import { fingerprint,legacyFingerprint,marker,parseFindingMarkers,parseMarkers } from '../scripts/lib/fingerprint.ts';
import type { Finding } from '../scripts/lib/types.ts';
const finding=(overrides:Partial<Finding>={}):Finding=>({criterion:'spec',severity:'medium',path:'src/a.ts',line:10,side:'RIGHT',message:'Missing validation on `email` field',...overrides});

test('v2 fingerprints are stable, locale-aware, and still ignore line and severity', () => {
  const base=finding();
  assert.match(fingerprint('pt-BR', base), /^[0-9a-f]{12}$/);
  assert.equal(fingerprint('pt-BR',base),fingerprint('pt-BR',finding({line:99,severity:'high'})));
  assert.notEqual(fingerprint('pt-BR', base), fingerprint('en-US', base));
});

test('legacy calls remain unchanged while the structured parser reads ordered v1 and v2 markers', () => {
  const legacy=legacyFingerprint(finding()),pt=fingerprint('pt-BR',finding());
  assert.equal(fingerprint(finding()), legacy);
  assert.equal(marker(legacy), `<!-- lgtm:v1:${legacy} -->`);
  assert.equal(marker('pt-BR', pt), `<!-- lgtm:v2:pt-BR:${pt} -->`);
  const body = `${marker(legacy)}\n${marker('pt-BR', pt)}`;
  assert.deepEqual(parseMarkers(body), [legacy]);
  assert.deepEqual(parseFindingMarkers(body), [
    { version: 'v1', locale: null, fingerprint: legacy },
    { version: 'v2', locale: 'pt-BR', fingerprint: pt },
  ]);
  assert.throws(() => marker('not-a-hash'), /fingerprint/);
  assert.throws(() => marker('fr-FR' as never, pt), /locale/);
});

test('resolveOverlaps keeps only the highest-weight criterion at one location', () => {
  const quality=finding({criterion:'quality',message:'quality'}),spec=finding({criterion:'spec',message:'spec'});
  assert.deepEqual(resolveOverlaps([quality, spec]), [spec]);
});

test('suppressPosted accepts v1 and same-locale v2 but ignores another v2 locale', () => {
  const candidate=finding(),legacy=parseFindingMarkers(marker(legacyFingerprint(candidate)));
  const pt=parseFindingMarkers(marker('pt-BR',fingerprint('pt-BR',candidate)));
  const en=parseFindingMarkers(marker('en-US',fingerprint('en-US',candidate)));
  assert.deepEqual(suppressPosted('pt-BR', [candidate], legacy), []);
  assert.deepEqual(suppressPosted('pt-BR', [candidate], pt), []);
  assert.deepEqual(suppressPosted('pt-BR', [candidate], en), [candidate]);
});
