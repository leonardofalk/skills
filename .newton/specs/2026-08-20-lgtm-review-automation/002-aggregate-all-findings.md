---
task: 2
slug: aggregate-all-findings
requires: [1]
status: pending
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/aggregate.ts
  - plugins/lgtm/scripts/lib/fingerprint.ts
  - plugins/lgtm/scripts/lib/dedupe.ts
  - plugins/lgtm/scripts/lib/types.ts
  - plugins/lgtm/tests/aggregate.test.ts
  - plugins/lgtm/tests/dedupe.test.ts
---

# Task Two — Aggregate All Findings

Read `000-overview.md` first.

## Goal

Publish every same-locale survivor without changing scoring, verdicts, overlap deduplication, stale resolution, or the v1 marker contract used by current consumers until Task 005 migrates them.

## Interfaces

Task 1 supplies `Locale` from `scripts/lib/invocation.ts`; `types.ts` re-exports it and retains all current exports, including both constant tables and their types.

Task 3 consumes these exact contracts:

```ts
export interface AggregateInput {
  results: AgentResult[];
  existingComments: string[];
  unverifiedCount: number;
  locale: Locale;
}

export interface AggregateOutput {
  locale: Locale;
  perCriterion: Record<Criterion, number>;
  total: number;
  verdict: 'APPROVE' | 'COMMENT';
  unverified: number;
  toPost: Finding[];
  overflow: Finding[];
  toResolve: string[];
}

export interface ParsedFindingMarker {
  readonly version: 'v1' | 'v2';
  readonly locale: Locale | null;
  readonly fingerprint: string;
}

export function legacyFingerprint(finding: Finding): string;
export function fingerprint(finding: Finding): string;
export function fingerprint(locale: Locale, finding: Finding): string;
export function marker(fingerprint: string): string;
export function marker(locale: Locale, fingerprint: string): string;
export function parseMarkers(body: string): string[];
export function parseFindingMarkers(body: string): ParsedFindingMarker[];
export function resolveOverlaps(findings: Finding[]): Finding[];
export function suppressPosted(
  locale: Locale,
  findings: Finding[],
  postedMarkers: readonly ParsedFindingMarker[],
): Finding[];
export function buildAggregate(input: AggregateInput): AggregateOutput;
```

The one-argument `fingerprint(finding)` and `marker(fingerprint)` overloads retain the current v1 identity and `<!-- lgtm:v1:<fingerprint> -->` output for `review-payload.ts`, `threads.ts`, and their tests. The two-argument overloads add locale to normalized criterion/path/message and render `<!-- lgtm:v2:<locale>:<fingerprint> -->`; both exclude line and severity. `parseMarkers(body)` retains its current ordered v1-only `string[]` result for `threads.ts`, while every new locale-aware path uses the distinctly named `parseFindingMarkers(body)` structured parser. Task 005 may migrate those legacy consumers without an intermediate broken suite.

Both marker renderers validate fingerprints as exactly 12 lowercase hexadecimal characters. The v2 overload also checks `pt-BR`, `en-US`, or `es-AR` against the Task 001 allowlist before interpolation. The structured parser uses one fixed-width, non-backtracking expression and ignores malformed or foreign HTML comments.

Order is fixed: overlap resolution; `scoreCriterion`, `totalScore`, and `decideVerdict`; suppression; stable descending-severity `toPost`. `overflow` stays empty. `toResolve` compares relevant markers with pre-suppression findings; other locales are ignored.

## Steps

- [ ] **Step 1: Write the failing aggregate and deduplication tests.** Replace `plugins/lgtm/tests/aggregate.test.ts` and `plugins/lgtm/tests/dedupe.test.ts` with this complete code:

  ```ts
  // plugins/lgtm/tests/aggregate.test.ts
  import assert from 'node:assert/strict';
  import { execFileSync } from 'node:child_process';
  import { mkdtempSync, writeFileSync } from 'node:fs';
  import { tmpdir } from 'node:os'; import { join } from 'node:path';
  import test from 'node:test';
  import { AggregateError, buildAggregate, type AggregateInput } from '../scripts/aggregate.ts';
  import { fingerprint, legacyFingerprint, marker } from '../scripts/lib/fingerprint.ts';
  import type { AgentResult, Criterion, Finding, Severity } from '../scripts/lib/types.ts';
  const finding=(criterion:Criterion,severity:Severity,overrides:Partial<Finding>={}):Finding=>({criterion,severity,path:'src/example.ts',line:1,side:'RIGHT',message:`${severity} finding in ${criterion}`,...overrides});
  const agentResult=(criterion:Criterion,findings:Finding[]):AgentResult=>({criterion,findings,questions:[]});
  const input=(overrides:Partial<AggregateInput>={}):AggregateInput=>({locale:'pt-BR',results:[],existingComments:[],unverifiedCount:0,...overrides});

  test('keeps the five fixed criterion scores, deductions, weighted total, and verdict rules', () => {
    const output=buildAggregate(input({locale:'en-US',results:[agentResult('spec',[finding('spec','medium')])]}));
    assert.equal(output.locale, 'en-US');
    assert.deepEqual(output.perCriterion,{spec:92,security:100,quality:100,patterns:100,performance:100});
    assert.deepEqual([output.total,output.verdict],[95.6,'APPROVE']);
  });
  test('blocks approval when unverifiedCount is nonzero even with a perfect score', () => {
    const output=buildAggregate(input({unverifiedCount:1}));
    assert.deepEqual([output.total,output.verdict,output.unverified],[100,'COMMENT',1]);
  });
  test('sends critical, high, medium, and low survivors to toPost with no overflow', () => {
    const findings=(['low','critical','medium','high'] as Severity[]).map(severity=>finding('spec',severity,{message:severity}));
    const output=buildAggregate(input({results:[agentResult('spec',findings)]}));
    assert.deepEqual([output.toPost.map(x=>x.severity),output.overflow],[['critical','high','medium','low'],[]]);
  });
  test('does not cap findings and preserves relative order within one severity', () => {
    const findings=Array.from({length:30},(_,i)=>finding('quality','low',{path:`src/file-${i}.ts`,message:`finding ${i}`}));
    const output=buildAggregate(input({results:[agentResult('quality',findings)]}));
    assert.deepEqual([output.toPost.length,output.toPost[0]?.message,output.toPost[29]?.message],[30,'finding 0','finding 29']);
  });
  test('scores before suppression, suppresses only the same locale, and resolves stale v1 markers', () => {
    const open=finding('spec','high'),same=buildAggregate(input({results:[agentResult('spec',[open])],existingComments:[marker('pt-BR',fingerprint('pt-BR',open))]}));
    assert.deepEqual([same.perCriterion.spec,same.verdict,same.toPost,same.toResolve],[75,'COMMENT',[],[]]);
    assert.deepEqual(buildAggregate(input({results:[agentResult('spec',[open])],existingComments:[marker('en-US',fingerprint('en-US',open))]})).toPost,[open]);
    const fixed=finding('security','critical',{path:'src/fixed.ts'}),old=legacyFingerprint(fixed);
    assert.deepEqual(buildAggregate(input({existingComments:[marker(old)]})).toResolve,[old]);
  });
  test('throws AggregateError for malformed runtime input', () => {
    for(const bad of [{results:'bad'},{existingComments:'bad'},{unverifiedCount:-1},{locale:'fr-FR'}])
      assert.throws(()=>buildAggregate(input(bad as Partial<AggregateInput>)),AggregateError);
  });
  const cli = new URL('../scripts/aggregate.ts', import.meta.url).pathname;
  test('CLI prints a serialized AggregateOutput', () => {
    const path=join(mkdtempSync(join(tmpdir(),'lgtm-aggregate-')),'input.json');
    writeFileSync(path,JSON.stringify(input({results:[agentResult('spec',[finding('spec','medium')])]})));
    const parsed=JSON.parse(execFileSync(process.execPath,[cli,path],{encoding:'utf8'}));
    assert.deepEqual([parsed.locale,parsed.total],['pt-BR',95.6]);
  });
  test('CLI exits 2 on usage errors', () => {
    assert.throws(()=>execFileSync(process.execPath,[cli],{encoding:'utf8',stdio:'pipe'}),(e:unknown)=>(e as {status:number}).status===2);
  });

  // plugins/lgtm/tests/dedupe.test.ts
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
  ```

- [ ] **Step 2: Run the targeted tests and observe RED.** Run:

  ```sh
  node --test plugins/lgtm/tests/aggregate.test.ts plugins/lgtm/tests/dedupe.test.ts
  ```

  Expect the exact diagnostic `does not provide an export named 'legacyFingerprint'`, `# pass 0`, `# fail 2`, and exit code `1`.

- [ ] **Step 3: Implement locale-aware identity and uncapped aggregation.** Replace the four implementation files with this complete code:

  ```ts
  // plugins/lgtm/scripts/lib/types.ts
  export type { Locale } from './invocation.ts';
  export const CRITERIA = ['spec', 'security', 'quality', 'patterns', 'performance'] as const;
  export type Criterion = (typeof CRITERIA)[number];
  export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
  export type Severity = (typeof SEVERITIES)[number];
  export interface Finding{criterion:Criterion;severity:Severity;path:string;line:number;side:'LEFT'|'RIGHT';message:string;provenance?:`written-rule:${string}`|`repo-precedent:${string}`|'general-practice'}
  export interface AgentResult{criterion:Criterion;findings:Finding[];questions:{id:string;text:string;blocks:string[]}[]}
  export const CRITERION_WEIGHTS:Record<Criterion,number>={spec:55,security:15,quality:12,patterns:10,performance:8};
  export const SEVERITY_DEDUCTIONS:Record<Severity,number>={critical:50,high:25,medium:8,low:1};

  // plugins/lgtm/scripts/lib/fingerprint.ts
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

  // plugins/lgtm/scripts/lib/dedupe.ts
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

  // plugins/lgtm/scripts/aggregate.ts
  import { readFileSync } from 'node:fs';
  import { SUPPORTED_LOCALES, type Locale } from './lib/invocation.ts';
  import { fingerprint, legacyFingerprint, parseFindingMarkers } from './lib/fingerprint.ts';
  import { resolveOverlaps, suppressPosted } from './lib/dedupe.ts';
  import { decideVerdict, scoreCriterion, totalScore } from './lib/score.ts';
  import { CRITERIA, type AgentResult, type Criterion, type Finding, type Severity } from './lib/types.ts';

  const SEVERITY_RANK: Record<Severity, number> = { critical: 3, high: 2, medium: 1, low: 0 };

  export interface AggregateInput{results:AgentResult[];existingComments:string[];unverifiedCount:number;locale:Locale}
  export interface AggregateOutput{locale:Locale;perCriterion:Record<Criterion,number>;total:number;verdict:'APPROVE'|'COMMENT';unverified:number;toPost:Finding[];overflow:Finding[];toResolve:string[]}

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
    } catch (error) {
      if (error instanceof AggregateError) {
        process.stderr.write(`${error.message}\n`);
        return 1;
      }
      throw error;
    }
  }

  if (import.meta.main) process.exit(main(process.argv.slice(2)));
  ```

- [ ] **Step 4: Run the focused tests, repository validation, and complete suite.** Run all commands:

  ```sh
  node --test plugins/lgtm/tests/aggregate.test.ts plugins/lgtm/tests/dedupe.test.ts
  npm run validate
  npm test
  ```

  Expect focused `# tests 12`, `# pass 12`, `# fail 0`, and exit code `0`; then `All marketplace and plugin manifests are valid.` and exit code `0`; finally a full-suite TAP summary with `# fail 0`, at least 95% line coverage, at least 95% function coverage, and exit code `0`. Do not assert the root suite's total test count because its glob includes every plugin. Preserve the declared interfaces and pipeline order through any refactor. In particular, this green gate proves that unchanged `review-payload.ts`, `threads.ts`, and `threads.test.ts` still compile and run through the v1 overloads before Task 005 migrates them.

- [ ] **Step 5: Commit exactly the task files.** Stage only the six files declared in frontmatter and commit them:

  ```sh
  git add plugins/lgtm/scripts/aggregate.ts plugins/lgtm/scripts/lib/fingerprint.ts plugins/lgtm/scripts/lib/dedupe.ts plugins/lgtm/scripts/lib/types.ts plugins/lgtm/tests/aggregate.test.ts plugins/lgtm/tests/dedupe.test.ts
  git commit -m "feat(lgtm): aggregate all findings"
  ```

  Before committing, `git diff --cached --name-only` must list exactly those six paths. Expect `[<branch> <commit>] feat(lgtm): aggregate all findings`, `6 files changed`, and exit code `0`.
