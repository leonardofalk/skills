---
task: 3
slug: localized-publication-plan
requires: [1, 2]
status: pending
model: sonnet
effort: high
skills:
  - meli-security-expert:meli-security-expert
files:
  - plugins/lgtm/scripts/lib/locales.ts
  - plugins/lgtm/scripts/lib/publication-plan.ts
  - plugins/lgtm/scripts/lib/review-payload.ts
  - plugins/lgtm/tests/locales.test.ts
  - plugins/lgtm/tests/publication-plan.test.ts
  - plugins/lgtm/tests/review-payload.test.ts
---

# Task Three — Localized Publication Plan

## Goal and interfaces

Build a validated, frozen, localized plan from Tasks 1–2 and `FileDiff`. Record the first non-binary file or `review-body` plus immutable mutation order; downstream never replans. Hash every aggregate, render, route, order, and question. Only `{{MAIN_SUMMARY_URL}}` is symbolic. Retain validated full-summary `buildReviewPayload` compatibility.

## Steps

- [ ] **Step 1: Replace all three tests with this complete RED suite.**

```ts
// plugins/lgtm/tests/locales.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { getLocale,supportedLocales } from "../scripts/lib/locales.ts";
test("deep-freezes all locale data",()=>{assert.deepEqual(supportedLocales,["pt-BR","en-US","es-AR"]);for(const l of supportedLocales)assert.ok(Object.isFrozen(getLocale(l).safeErrors));assert.throws(()=>{(supportedLocales as any)[0]="x";},/read only/i);assert.throws(()=>{(getLocale("pt-BR").safeErrors as any).summary_create_failed="x";},/read only/i);assert.deepEqual([getLocale("pt-BR").verdict,getLocale("en-US").summaryLink,getLocale("es-AR").safeErrors.summary_create_failed],["Veredito","View the full review summary","No se pudo crear el resumen de la revisión."]);});

// plugins/lgtm/tests/review-payload.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import type { AggregateOutput } from "../scripts/aggregate.ts";
import { fingerprint,marker } from "../scripts/lib/fingerprint.ts";
import { parseDiff } from "../scripts/lib/hunks.ts";
import { PayloadError,buildReviewPayload,renderInlineComment,renderSafeError,sanitizeFindingMessage } from "../scripts/lib/review-payload.ts";
import type { Finding } from "../scripts/lib/types.ts";
const finding:Finding={criterion:"security",severity:"critical",path:"src/a.ts",line:2,side:"RIGHT",message:"Use `escapeHtml` before rendering."};
const aggregate=(x:Partial<AggregateOutput>={}):AggregateOutput=>({locale:"en-US",perCriterion:{spec:100,security:50,quality:100,patterns:100,performance:100},total:92.5,verdict:"COMMENT",unverified:0,toPost:[finding],overflow:[],toResolve:[],...x});
const files=parseDiff("diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1,2 @@\n const a = 1;\n+const b = 2;\n");
test("renders safely and guards the adapter",()=>{assert.match(renderInlineComment("pt-BR",finding),new RegExp(marker("pt-BR",fingerprint("pt-BR",finding))));assert.throws(()=>renderInlineComment("en-US",{...finding,message:"<img>"}),/unsafe/);assert.match(renderSafeError("es-AR",{stage:"summary",code:"summary_create_failed"}),/No se pudo/);assert.throws(()=>renderSafeError("en-US",{stage:"summary",code:"review_publish_failed"} as never),/unsupported/);const value=buildReviewPayload(aggregate(),files);assert.deepEqual([value.payload.event,value.payload.comments?.length],["COMMENT",1]);assert.match(value.payload.body,/# Review summary/);const forged={...aggregate(),verdict:"REQUEST_CHANGES"} as unknown as AggregateOutput;assert.throws(()=>buildReviewPayload(forged,files),(e:unknown)=>e instanceof PayloadError&&e.code==="invalid-verdict"&&e.message==="invalid aggregate verdict");for(const bad of [{...aggregate(),total:NaN},{...aggregate(),perCriterion:{spec:100}}])assert.throws(()=>buildReviewPayload(bad as AggregateOutput,files),PayloadError);});
test("escapes GFM strikethrough without changing code spans",()=>{assert.equal(sanitizeFindingMessage("Do not render ~~hidden~~ but keep `~~literal~~`."),"Do not render \\~\\~hidden\\~\\~ but keep `~~literal~~`.");});
test("deep-copies and freezes unanchored findings",()=>{const original={...finding,path:"src/off.ts",line:99,message:"Original message"},value=buildReviewPayload(aggregate({toPost:[original]}),[]),returned=value.unanchored[0]!;assert.ok(Object.isFrozen(value)&&Object.isFrozen(value.payload)&&Object.isFrozen(value.unanchored)&&Object.isFrozen(returned));assert.notStrictEqual(returned,original);original.message="Mutated after build";assert.equal(returned.message,"Original message");assert.throws(()=>{returned.message="Mutated return";},/read only/i);});

// plugins/lgtm/tests/publication-plan.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import type { AggregateOutput } from "../scripts/aggregate.ts";
import { parseDiff } from "../scripts/lib/hunks.ts";
import type { Locale } from "../scripts/lib/invocation.ts";
import { getLocale } from "../scripts/lib/locales.ts";
import { createPublicationPlan,renderPreview } from "../scripts/lib/publication-plan.ts";
const files=parseDiff("diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\ndiff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1,2 @@\n const a = 1;\n+const b = 2;\n");
const anchored={criterion:"security",severity:"high",path:"src/a.ts",line:2,side:"RIGHT",message:"Validate `token`."} as const,missed={criterion:"quality",severity:"low",path:"src/off.ts",line:99,side:"RIGHT",message:"Add `edge case`."} as const;
const aggregate=(locale:Locale="en-US"):AggregateOutput=>({locale,perCriterion:{spec:100,security:75,quality:99,patterns:100,performance:100},total:92.63,verdict:"COMMENT",unverified:1,toPost:[anchored,missed],overflow:[],toResolve:["stale"]});
const questions=[{criterion:"spec",id:"q1",text:"Which contract?",blocks:["approval"]}] as const;
const fixture=(locale:Locale="en-US")=>createPublicationPlan({pr:44,auto:true,locale},aggregate(locale),files,questions);
test("records immutable routing, fallback, and complete hash input",()=>{const p=fixture();assert.deepEqual([p.summaryDestination,p.summaryFilePath,p.mutationOrder,p.comments.length,p.unanchored[0]?.failureReason],["file-comment","src/a.ts",["create-file-summary","publish-atomic-review","resolve-threads"],1,"diff_anchor_unavailable"]);assert.match(p.summaryMarkdown,/`src\/off\.ts:99`/);const input=JSON.parse(p.runFingerprintInput);assert.deepEqual([input.aggregate,input.routing,input.unansweredQuestions],[aggregate(),{summaryDestination:"file-comment",summaryFilePath:"src/a.ts",mutationOrder:["create-file-summary","publish-atomic-review","resolve-threads"]},questions]);assert.ok(Object.isFrozen(p.mutationOrder)&&Object.isFrozen(p.unansweredQuestions[0]!.blocks));assert.throws(()=>(p.unansweredQuestions[0]!.blocks as string[]).push("x"),/read only|extensible/i);const f=createPublicationPlan({pr:44,auto:false,locale:"en-US"},aggregate(),files.slice(0,1),[]);assert.deepEqual([f.summaryDestination,f.summaryFilePath,f.mutationOrder,f.reviewBodyMarkdown],["review-body",null,["publish-atomic-review","resolve-threads"],f.summaryMarkdown]);assert.doesNotMatch(f.reviewBodyMarkdown,/MAIN_SUMMARY_URL/);});
test("localizes all three outputs",()=>{for(const l of ["pt-BR","en-US","es-AR"] as const){const p=fixture(l),t=getLocale(l),preview=renderPreview(p);assert.ok(p.summaryMarkdown.includes(t.title));assert.ok(p.reviewBodyMarkdown.includes(t.summaryLink));for(const x of [t.summaryDestination,t.fileComment,t.destination,t.inline,t.threadResolutions])assert.ok(preview.includes(x));}});
```

- [ ] **Step 2: Run RED.**

```sh
node --test plugins/lgtm/tests/locales.test.ts plugins/lgtm/tests/publication-plan.test.ts plugins/lgtm/tests/review-payload.test.ts
```

Expect exit `1`, `# fail 3`, and a missing required export.

- [ ] **Step 3: Replace all three implementation files with this complete code.**

```ts
// plugins/lgtm/scripts/lib/locales.ts
import { SUPPORTED_LOCALES,type Locale } from "./invocation.ts";
export type { Locale } from "./invocation.ts";
export const supportedLocales=Object.freeze([...SUPPORTED_LOCALES]) as readonly Locale[];
const keys=["title","verdict","score","criteria","criterion","severities","severity","unverified","unanchored","summaryLink","anchorFailure","previewSummary","atomicReview","threadResolutions","unansweredQuestions","summaryDestination","summaryFile","mutationOrder","destination","path","line","side","reason","none","inline","summary","fileComment","reviewBody","createFileSummary","publishAtomicReview","resolveThreads"] as const;
type Key=(typeof keys)[number];type ErrorCode="summary_create_failed"|"review_publish_failed"|"thread_resolution_failed"|"error_reply_failed";
export type LocaleText=Readonly<Record<Key,string>&{safeErrors:Readonly<Record<ErrorCode,string>>}>;
const freeze=<T extends object>(x:T):Readonly<T>=>{for(const v of Object.values(x))if(v&&typeof v==="object")freeze(v as object);return Object.freeze(x);};
const row=(values:string,errors:string):LocaleText=>{const v=values.split("|"),e=errors.split("|");return freeze({...Object.fromEntries(keys.map((k,i)=>[k,v[i]!])) as Record<Key,string>,safeErrors:freeze({summary_create_failed:e[0]!,review_publish_failed:e[1]!,thread_resolution_failed:e[2]!,error_reply_failed:e[3]!})});};
const catalog=freeze({
"pt-BR":row("Resumo da revisão|Veredito|Pontuação|Pontuação por critério|Critério|Contagem por severidade|Severidade|Não verificado|Achados sem âncora|Ver o resumo completo da revisão|Este caminho, linha e lado exatos não aceitam comentário no diff do pull request.|Resumo|Revisão atômica|Resoluções de conversas|Perguntas sem resposta|Destino do resumo|Arquivo do resumo|Ordem das mutações|destino|caminho|linha|lado|motivo|nenhum|no diff|resumo|comentário no arquivo|corpo da revisão|criar resumo no arquivo|publicar revisão atômica|resolver conversas","Não foi possível criar o resumo da revisão.|Não foi possível publicar a revisão.|Não foi possível resolver as conversas obsoletas.|Não foi possível publicar a resposta de erro segura."),
"en-US":row("Review summary|Verdict|Score|Criterion scores|Criterion|Severity counts|Severity|Unverified|Unanchored findings|View the full review summary|This exact path, line, and side are not commentable in the pull request diff.|Summary|Atomic review|Thread resolutions|Unanswered questions|Summary destination|Summary file|Mutation order|destination|path|line|side|reason|none|inline|summary|file-level comment|review body|create file summary|publish atomic review|resolve threads","The review summary could not be created.|The review could not be published.|Stale review threads could not be resolved.|The safe error reply could not be published."),
"es-AR":row("Resumen de la revisión|Veredicto|Puntaje|Puntaje por criterio|Criterio|Cantidad por severidad|Severidad|No verificado|Hallazgos sin ancla|Ver el resumen completo de la revisión|Esta ruta, línea y lado exactos no admiten comentarios en el diff del pull request.|Resumen|Revisión atómica|Resoluciones de conversaciones|Preguntas sin respuesta|Destino del resumen|Archivo del resumen|Orden de mutaciones|destino|ruta|línea|lado|motivo|ninguno|en el diff|resumen|comentario en archivo|cuerpo de la revisión|crear resumen en archivo|publicar revisión atómica|resolver conversaciones","No se pudo crear el resumen de la revisión.|No se pudo publicar la revisión.|No se pudieron resolver las conversaciones obsoletas.|No se pudo publicar la respuesta de error segura." )});
export function getLocale(locale:Locale):LocaleText{if(!supportedLocales.includes(locale))throw new Error("unsupported locale");return catalog[locale];}

// plugins/lgtm/scripts/lib/review-payload.ts
import type { AggregateOutput } from "../aggregate.ts";
import { fingerprint,marker } from "./fingerprint.ts";
import type { FileDiff } from "./hunks.ts";
import type { Locale } from "./invocation.ts";
import { getLocale } from "./locales.ts";
import { createPublicationPlan } from "./publication-plan.ts";
import { CRITERIA,SEVERITIES,type Finding,type Severity } from "./types.ts";
const colors:Readonly<Record<Severity,string>>=Object.freeze({critical:"red",high:"orange",medium:"yellow",low:"blue"}),allowed=Object.freeze({summary:"summary_create_failed",review:"review_publish_failed",threads:"thread_resolution_failed",reply:"error_reply_failed"} as const);
export type SafePublicationError={ [S in keyof typeof allowed]:Readonly<{stage:S;code:(typeof allowed)[S]}> }[keyof typeof allowed];
export interface ReviewComment{readonly path:string;readonly line:number;readonly side:"LEFT"|"RIGHT";readonly body:string}export interface ReviewPayload{readonly event:"COMMENT"|"APPROVE";readonly body:string;readonly comments?:readonly ReviewComment[]}export interface PayloadResult{readonly payload:ReviewPayload;readonly unanchored:Finding[]}
export type PayloadErrorCode="invalid-verdict"|"invalid-aggregate";export class PayloadError extends Error{readonly code:PayloadErrorCode;constructor(code:PayloadErrorCode,message:string){super(message);this.name="PayloadError";this.code=code;}}
const deepFreeze=<T>(x:T):T=>{if(x&&typeof x==="object"&&!Object.isFrozen(x)){for(const v of Object.values(x as Record<string,unknown>))deepFreeze(v);Object.freeze(x);}return x;},escape=(x:string)=>x.replace(/[\\*_[\]()#+\-!|>~]/g,"\\$&"),unsafe=(x:string)=>x.includes("![")||/<[^>]*>/.test(x)||/(^|\W)@[\w-]+/.test(x);
export function sanitizeFindingMessage(x:string):string{if(typeof x!=="string"||!x||x.length>8000)throw new Error("unsafe finding message");return x.split(/(`[^`\r\n]+`)/).map((part,i)=>{if(i%2)return part;if(unsafe(part)||part.includes("`"))throw new Error("unsafe finding message");return escape(part);}).join("");}
export function renderInlineComment(locale:Locale,f:Finding):string{getLocale(locale);if(!CRITERIA.includes(f.criterion)||!SEVERITIES.includes(f.severity))throw new Error("unsupported badge value");return `![${f.criterion} ${f.severity}](https://img.shields.io/badge/${f.severity}-${colors[f.severity]}?style=for-the-badge&label=${f.criterion})\n\n${sanitizeFindingMessage(f.message)}\n\n${marker(locale,fingerprint(locale,f))}`;}
export function renderSafeError(locale:Locale,e:SafePublicationError):string{if(allowed[e.stage]!==e.code)throw new Error("unsupported safe error");return `${e.stage}/${e.code} — ${getLocale(locale).safeErrors[e.code]}`;}
export function assertAggregate(a:AggregateOutput):void{const arrays=[a?.toPost,a?.overflow,a?.toResolve],valid=(x:number)=>Number.isFinite(x)&&x>=0&&x<=100;if(!a||arrays.some(x=>!Array.isArray(x))||!Number.isInteger(a.unverified)||a.unverified<0)throw new PayloadError("invalid-aggregate","invalid aggregate data");if(a.verdict!=="COMMENT"&&a.verdict!=="APPROVE")throw new PayloadError("invalid-verdict","invalid aggregate verdict");if(!valid(a.total)||!a.perCriterion||Object.keys(a.perCriterion).length!==5||CRITERIA.some(k=>!valid(a.perCriterion[k])))throw new PayloadError("invalid-aggregate","invalid aggregate scores");}
/** @deprecated Task 5 migrates the caller to PublicationPlan. */
export function buildReviewPayload(a:AggregateOutput,files:FileDiff[]):PayloadResult{assertAggregate(a);const p=createPublicationPlan({pr:1,auto:false,locale:a.locale},a,files,[]),comments=Object.freeze(p.comments.map(({path,line,side,markdown})=>Object.freeze({path,line,side,body:markdown}))),payload=Object.freeze({event:a.verdict,body:p.summaryMarkdown,...(comments.length?{comments}:{})}),unanchored=deepFreeze(a.toPost.filter(f=>p.unanchored.some(x=>x.path===f.path&&x.line===f.line&&x.side===f.side)).map(f=>structuredClone(f)));return deepFreeze({payload,unanchored}) as PayloadResult;}

// plugins/lgtm/scripts/lib/publication-plan.ts
import { createHash } from "node:crypto";
import type { AggregateOutput } from "../aggregate.ts";
import { fingerprint,marker } from "./fingerprint.ts";
import { isCommentable,type FileDiff } from "./hunks.ts";
import type { InvocationOptions,Locale } from "./invocation.ts";
import { getLocale } from "./locales.ts";
import { PayloadError,assertAggregate,renderInlineComment } from "./review-payload.ts";
import { CRITERIA,SEVERITIES,type Criterion,type Finding,type Severity } from "./types.ts";
export type Destination="inline"|"summary";export type SummaryDestination="file-comment"|"review-body";export type MutationStep="create-file-summary"|"publish-atomic-review"|"resolve-threads";export type AnchorFailureCode="diff_anchor_unavailable";
export interface UnansweredQuestion{readonly criterion:Criterion;readonly id:string;readonly text:string;readonly blocks:readonly string[]}export interface PlannedComment{readonly destination:Destination;readonly criterion:Criterion;readonly severity:Severity;readonly path:string;readonly line:number;readonly side:"LEFT"|"RIGHT";readonly markdown:string;readonly failureReason?:AnchorFailureCode}
export interface PublicationPlan{readonly pr:number;readonly auto:boolean;readonly locale:Locale;readonly total:number;readonly verdict:"COMMENT"|"APPROVE";readonly unverified:number;readonly summaryDestination:SummaryDestination;readonly summaryFilePath:string|null;readonly mutationOrder:readonly MutationStep[];readonly summaryMarkdown:string;readonly reviewBodyMarkdown:string;readonly comments:readonly PlannedComment[];readonly unanchored:readonly PlannedComment[];readonly findingMarkers:readonly string[];readonly toResolve:readonly string[];readonly unansweredQuestions:readonly UnansweredQuestion[];readonly runFingerprintInput:string}
function freeze<T>(x:T):T{if(x&&typeof x==="object"&&!Object.isFrozen(x)){for(const v of Object.values(x as Record<string,unknown>))freeze(v);Object.freeze(x);}return x;}const safePath=(x:string)=>Boolean(x)&&!/[\r\n`]/.test(x);
function route(locale:Locale,f:Finding,d:Destination):PlannedComment{if(!safePath(f.path)||!Number.isInteger(f.line)||f.line<1||!["LEFT","RIGHT"].includes(f.side))throw new PayloadError("invalid-aggregate","invalid finding location");return{destination:d,criterion:f.criterion,severity:f.severity,path:f.path,line:f.line,side:f.side,markdown:renderInlineComment(locale,f),...(d==="summary"?{failureReason:"diff_anchor_unavailable" as const}:{})};}
function summary(a:AggregateOutput,u:readonly PlannedComment[],counts:Record<Severity,number>):string{const t=getLocale(a.locale),rows=CRITERIA.map(k=>`| ${k} | ${a.perCriterion[k]} |`).join("\n"),sev=SEVERITIES.map(k=>`- ${k}: ${counts[k]}`).join("\n"),miss=u.length?`\n\n## ${t.unanchored}\n\n${u.map(x=>`### \`${x.path}:${x.line}\`\n\n${t.path}: \`${x.path}\`; ${t.line}: ${x.line}; ${t.side}: ${x.side}; ${t.criterion}: ${x.criterion}; ${t.severity}: ${x.severity}\n\n${x.markdown}\n\n${t.reason}: \`${x.failureReason}\` — ${t.anchorFailure}`).join("\n\n")}`:"";return`# ${t.title}\n\n${t.verdict}: **${a.verdict}**\n${t.score}: **${a.total}/100**\n\n## ${t.criteria}\n\n| ${t.criterion} | ${t.score} |\n| --- | ---: |\n${rows}\n\n## ${t.severities}\n\n${sev}\n- ${t.unverified}: ${a.unverified}${miss}`;}
export function createPublicationPlan(o:InvocationOptions,a:AggregateOutput,files:readonly FileDiff[],unanswered:readonly UnansweredQuestion[]):PublicationPlan{assertAggregate(a);if(o.locale!==a.locale)throw new PayloadError("invalid-aggregate","locales differ");if(a.verdict==="APPROVE"&&a.unverified)throw new PayloadError("invalid-aggregate","cannot approve unverified");if(a.overflow.length)throw new PayloadError("invalid-aggregate","overflow must be empty");const target=files.find(x=>!x.isBinary&&safePath(x.path)),summaryFilePath=target?.path??null,summaryDestination:SummaryDestination=target?"file-comment":"review-body",mutationOrder:MutationStep[]=target?["create-file-summary","publish-atomic-review","resolve-threads"]:["publish-atomic-review","resolve-threads"],routed=a.toPost.map(f=>route(o.locale,f,isCommentable([...files],f.path,f.line,f.side)?"inline":"summary")),comments=routed.filter(x=>x.destination==="inline"),unanchored=routed.filter(x=>x.destination==="summary"),counts=Object.fromEntries(SEVERITIES.map(k=>[k,a.toPost.filter(f=>f.severity===k).length])) as Record<Severity,number>,summaryMarkdown=summary(a,unanchored,counts),reviewBodyMarkdown=target?`[${getLocale(o.locale).summaryLink}]({{MAIN_SUMMARY_URL}})`:summaryMarkdown,questions=structuredClone(unanswered),routing={summaryDestination,summaryFilePath,mutationOrder:[...mutationOrder]},rendered={summaryMarkdown,reviewBodyMarkdown,comments,unanchored},runFingerprintInput=JSON.stringify({pr:o.pr,auto:o.auto,locale:o.locale,aggregate:structuredClone(a),routing,rendered,unansweredQuestions:questions});return freeze({pr:o.pr,auto:o.auto,locale:o.locale,total:a.total,verdict:a.verdict,unverified:a.unverified,summaryDestination,summaryFilePath,mutationOrder,summaryMarkdown,reviewBodyMarkdown,comments,unanchored,findingMarkers:a.toPost.map(x=>marker(o.locale,fingerprint(o.locale,x))),toResolve:[...a.toResolve],unansweredQuestions:questions,runFingerprintInput});}
export function hashPublicationPlan(p:PublicationPlan):string{return createHash("sha256").update(p.runFingerprintInput).digest("hex");}
export function renderPreview(p:PublicationPlan):string{const t=getLocale(p.locale),dest=p.summaryDestination==="file-comment"?t.fileComment:t.reviewBody,names={"create-file-summary":t.createFileSummary,"publish-atomic-review":t.publishAtomicReview,"resolve-threads":t.resolveThreads},out=[`## ${t.previewSummary}\n${p.summaryMarkdown}`,`${t.summaryDestination}: ${dest}\n${t.summaryFile}: ${p.summaryFilePath??t.none}\n${t.mutationOrder}: ${p.mutationOrder.map(x=>names[x]).join(" -> ")}`,`## ${t.atomicReview}\n${p.reviewBodyMarkdown}`];for(const x of [...p.comments,...p.unanchored])out.push(`${t.destination}: ${x.destination==="inline"?t.inline:t.summary}; ${t.path}: ${x.path}; ${t.line}: ${x.line}; ${t.side}: ${x.side}; ${t.criterion}: ${x.criterion}; ${t.severity}: ${x.severity}${x.failureReason?`; ${t.reason}: ${x.failureReason}`:""}\n${x.markdown}`);out.push(`## ${t.threadResolutions}\n${p.toResolve.map(x=>`- ${x}`).join("\n")||`- ${t.none}`}`,`## ${t.unansweredQuestions}\n${p.unansweredQuestions.map(x=>JSON.stringify(x)).join("\n")||`- ${t.none}`}`);return out.join("\n\n");}
```

- [ ] **Step 4: Run GREEN and the complete suite.**

```sh
node --test plugins/lgtm/tests/locales.test.ts plugins/lgtm/tests/publication-plan.test.ts plugins/lgtm/tests/review-payload.test.ts
npm test
```

Expect focused `# tests 6`, `# pass 6`, `# fail 0`; full `# fail 0` and ≥95% line/function coverage.

- [ ] **Step 5: Stage exactly the frontmatter files, verify, and commit.**

```sh
git add plugins/lgtm/scripts/lib/locales.ts plugins/lgtm/scripts/lib/publication-plan.ts plugins/lgtm/scripts/lib/review-payload.ts plugins/lgtm/tests/locales.test.ts plugins/lgtm/tests/publication-plan.test.ts plugins/lgtm/tests/review-payload.test.ts
git diff --cached --name-only
git commit -m "feat(lgtm): plan localized review publication"
```

Require exactly the six frontmatter paths staged and commit output `6 files changed`; otherwise stop.
