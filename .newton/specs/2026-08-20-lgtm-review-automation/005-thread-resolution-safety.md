---
task: 5
slug: thread-resolution-safety
requires: [2, 4]
status: pending
model: opus
effort: high
skills:
  - meli-security-expert:meli-security-expert
files:
  - plugins/lgtm/scripts/resolve-threads.ts
  - plugins/lgtm/scripts/lib/threads.ts
  - plugins/lgtm/tests/threads.test.ts
---

# Task Five — Thread Resolution Safety

Read `000-overview.md` first.

## Goal

Make v1/v2 thread resolution bounded, truncation-aware, race-safe, and partial-count preserving for the CLI and publisher.

## Interfaces

Consume Task 002 marker parsers and Task 004 `GhRunner` types. Preserve `REVIEW_THREADS_QUERY`, `RESOLVE_REVIEW_THREAD_MUTATION`, `ReviewThreadComment`, `ReviewThread`, `ThreadsParseError`, `parseThreads`, `isResolvable`, and synchronous `main`. Produce:

```ts
export interface ThreadWriteResult { readonly code:number;readonly stdout:string;readonly stderr:string }
export interface ThreadWriteRunner { run(args:string[],stdin:string):Promise<ThreadWriteResult> }
export interface ThreadPublicationRunner { readonly read:import("./lib/gh.ts").GhRunner;readonly write:ThreadWriteRunner }
export interface ThreadResolutionResult { readonly resolved:number;readonly failed:number }
export interface ResolveStaleThreadsInput { readonly runner:ThreadPublicationRunner;readonly pr:number;readonly ownerLogin:string;readonly locale:import("./lib/invocation.ts").Locale;readonly staleFingerprints:readonly string[];readonly beforeMutation:()=>void|Promise<void> }
export function parseResolvedThread(value:unknown,requestedId:string):true;
export function resolveStaleThreads(input:ResolveStaleThreadsInput):Promise<Readonly<ThreadResolutionResult>>;
```

Three arguments mean v1-only; four also accept same-locale v2. `UNRESOLVE_REVIEW_THREAD_MUTATION`/`parseUnresolvedThread` compensate races. Commands are fixed arrays; errors are sanitized.

## Steps

- [ ] **Step 1: Replace `plugins/lgtm/tests/threads.test.ts` with this complete failing suite.**

```ts
import assert from "node:assert/strict";import test from "node:test";
import {marker} from "../scripts/lib/fingerprint.ts";import type {GhResult,GhRunner} from "../scripts/lib/gh.ts";
import {main,resolveStaleThreads,MAX_GH_THREAD_STDOUT_BYTES as OUT_MAX,MAX_GH_THREAD_STDERR_BYTES as ERR_MAX,MAX_THREAD_STDIN_BYTES as IN_MAX,type ThreadPublicationRunner,type ThreadWriteResult} from "../scripts/resolve-threads.ts";
import {REVIEW_THREADS_QUERY as QUERY,RESOLVE_REVIEW_THREAD_MUTATION as RESOLVE,UNRESOLVE_REVIEW_THREAD_MUTATION as UNRESOLVE,ThreadsParseError,isResolvable,parseResolvedThread,parseThreads,parseUnresolvedThread,type ReviewThread} from "../scripts/lib/threads.ts";
const SELF="leonardofalk",PR=42,FP="aaaaaaaaaaaa",OTHER="bbbbbbbbbbbb",CONFIRM=["--confirm"],INPUT=JSON.stringify({toResolve:[FP]}),eq=assert.deepEqual,equal=assert.equal;
const comment=(authorLogin:string|null,body:string)=>({author:authorLogin===null?null:{login:authorLogin},body});
const raw=(id:string,body=marker(FP),extra:object={})=>({id,isResolved:false,isOutdated:false,comments:{nodes:[comment(SELF,body)],pageInfo:{hasNextPage:false}},...extra});
const graph=(nodes:unknown[],hasNextPage=false)=>({data:{repository:{pullRequest:{reviewThreads:{nodes,pageInfo:{hasNextPage}}}}}});
const thread=(x:Partial<ReviewThread>={}):ReviewThread=>({id:"PRRT_1",isResolved:false,isOutdated:false,comments:[{authorLogin:SELF,body:marker(FP)}],...x});
const same=(a:string[],b:string[])=>JSON.stringify(a)===JSON.stringify(b);
test("keeps connection metadata and mutation documents",()=>{assert.match(QUERY,/reviewThreads\(first: 100\)/);assert.match(QUERY,/comments\(first: 50\)/);equal((QUERY.match(/pageInfo \{ hasNextPage \}/g)??[]).length,2);assert.match(RESOLVE,/threadId: \$threadId/);assert.match(UNRESOLVE,/unresolveReviewThread/);});
test("maps and freezes deleted authors",()=>{const value=parseThreads(graph([raw("PRRT_1",marker(FP),{comments:{nodes:[comment(SELF,marker(FP)),comment(null,"deleted")],pageInfo:{hasNextPage:false}}})]));equal(value[0]!.comments[1]!.authorLogin,null);assert.ok(Object.isFrozen(value)&&Object.isFrozen(value[0])&&Object.isFrozen(value[0]!.comments)&&Object.isFrozen(value[0]!.comments[0]));});
test("rejects malformed and truncated connections",()=>{const values=[{data:{}},graph([{...raw("PRRT_1"),extra:true}]),graph([raw("PRRT_1"),raw("PRRT_1")]),graph([raw("bad id")]),graph(Array.from({length:100},(_,i)=>raw(`PRRT_${i}`)),true),graph([raw("PRRT_1",marker(FP),{comments:{nodes:Array.from({length:50},()=>comment(SELF,"x")),pageInfo:{hasNextPage:true}}})]),graph([raw("PRRT_1",marker(FP),{comments:{nodes:Array.from({length:51},()=>comment(SELF,"x")),pageInfo:{hasNextPage:false}}})])];for(const value of values)assert.throws(()=>parseThreads(value),ThreadsParseError);});
test("selects v1 globally and v2 by locale",()=>{const stale=new Set([FP]),v2=(locale:"pt-BR"|"en-US")=>thread({comments:[{authorLogin:SELF,body:marker(locale,FP)}]});equal(isResolvable(thread(),stale,SELF),true);equal(isResolvable(v2("pt-BR"),stale,SELF),false);equal(isResolvable(v2("pt-BR"),stale,SELF,"pt-BR"),true);equal(isResolvable(v2("en-US"),stale,SELF,"pt-BR"),false);});
test("rejects unsafe threads",()=>{const stale=new Set([FP]);for(const value of [thread({isResolved:true}),thread({comments:[]}),thread({comments:[{authorLogin:SELF,body:"plain"}]}),thread({comments:[{authorLogin:SELF,body:marker(OTHER)}]}),thread({comments:[{authorLogin:null,body:marker(FP)}]}),thread({comments:[{authorLogin:SELF,body:marker(FP)},{authorLogin:"human",body:"reply"}]}),{...thread(),id:"bad id"}])equal(isResolvable(value as ReviewThread,stale,SELF,"pt-BR"),false);});
test("parses only the requested mutation state",()=>{equal(parseResolvedThread({data:{resolveReviewThread:{thread:{id:"PRRT_1",isResolved:true}}}},"PRRT_1"),true);equal(parseUnresolvedThread({data:{unresolveReviewThread:{thread:{id:"PRRT_1",isResolved:false}}}},"PRRT_1"),true);for(const value of [{data:{resolveReviewThread:{thread:{id:"PRRT_2",isResolved:true}}}},{data:{resolveReviewThread:{thread:{id:"PRRT_1",isResolved:false}}}},{data:{resolveReviewThread:{thread:{id:"PRRT_1",isResolved:true,extra:1}}}}])assert.throws(()=>parseResolvedThread(value,"PRRT_1"),ThreadsParseError);});
const REPO_ARGS=["repo","view","--json","owner,name","--jq","{owner: .owner.login, repo: .name}"];
const FETCH_ARGS=["api","graphql","-f",`query=${QUERY}`,"-f","owner=acme","-f","repo=repo","-F",`number=${PR}`];
class CliRunner implements GhRunner{readonly calls:string[][]=[];readonly nodes:ReturnType<typeof raw>[];readonly fail=new Set<string>();readonly override=new Map<string,GhResult>();readonly replyOnResolve=new Set<string>();fetchValue:unknown=null;constructor(bodies:string[]=[marker(FP)]){this.nodes=bodies.map((body,index)=>raw(`PRRT_${index+1}`,body));}run(args:string[]):GhResult{this.calls.push([...args]);if(same(args,REPO_ARGS))return this.result("repo",JSON.stringify({owner:"acme",repo:"repo"}));if(same(args,["pr","view","--json","number"]))return this.result("pr",JSON.stringify({number:PR}));if(same(args,["api","user","--jq","{login: .login}"]))return this.result("user",JSON.stringify({login:SELF}));if(same(args,FETCH_ARGS))return this.result("fetch",JSON.stringify(this.fetchValue??graph(this.nodes)));const id=args.at(-1)?.replace("threadId=","")??"",resolve=["api","graphql","-f",`query=${RESOLVE}`,"-f",`threadId=${id}`],unresolve=["api","graphql","-f",`query=${UNRESOLVE}`,"-f",`threadId=${id}`];if(same(args,resolve)&&/^PRRT_[1-9][0-9]*$/.test(id)){const key=`resolve:${id}`,custom=this.override.get(key);if(custom)return custom;if(!this.fail.has(key)){const node=this.nodes.find(value=>value.id===id);if(node){node.isResolved=true;if(this.replyOnResolve.has(id))node.comments.nodes.push(comment("human","reply"));}}return this.result(key,JSON.stringify({data:{resolveReviewThread:{thread:{id,isResolved:!this.fail.has(key)}}}}));}if(same(args,unresolve)&&/^PRRT_[1-9][0-9]*$/.test(id)){const key=`unresolve:${id}`,custom=this.override.get(key);if(custom)return custom;if(!this.fail.has(key)){const node=this.nodes.find(value=>value.id===id);if(node)node.isResolved=false;}return this.result(key,JSON.stringify({data:{unresolveReviewThread:{thread:{id,isResolved:this.fail.has(key)}}}}));}throw new Error("unknown fake call");}result(key:string,stdout:string):GhResult{const custom=this.override.get(key);if(custom)return custom;return this.fail.has(key)?{code:1,stdout:"",stderr:"ghp_secret"}:{code:0,stdout,stderr:""};}}
function capture(stream:"stdout"|"stderr",fn:()=>number){let text="";const old=process[stream].write.bind(process[stream]);process[stream].write=((value:string)=>{text+=value;return true;}) as typeof old;try{return{code:fn(),text};}finally{process[stream].write=old;}}
test("CLI preserves gates, input, and empty zero-I/O",()=>{const gh=new CliRunner();equal(main(["--bad"],"{}",gh),2);equal(main([...CONFIRM,"--confirm"],"{}",gh),2);equal(capture("stderr",()=>main([],"{}",gh)).code,1);equal(capture("stderr",()=>main(CONFIRM,'{"toResolve":[1]}',gh)).code,1);const empty=capture("stdout",()=>main(CONFIRM,'{"toResolve":[]}',gh));eq([empty.code,JSON.parse(empty.text),gh.calls.length],[0,{resolved:0},0]);});
test("CLI resolves v1 with exact variables",()=>{const gh=new CliRunner([marker(FP),marker(OTHER)]),out=capture("stdout",()=>main(CONFIRM,INPUT,gh));eq([out.code,JSON.parse(out.text)],[0,{resolved:1}]);assert.ok(gh.calls.some(args=>same(args,REPO_ARGS)));assert.ok(gh.calls.some(args=>same(args,FETCH_ARGS)));});
test("CLI preserves partial count and read exits",()=>{const gh=new CliRunner([marker(FP),marker(OTHER)]);gh.fail.add("resolve:PRRT_2");const out=capture("stdout",()=>main(CONFIRM,JSON.stringify({toResolve:[FP,OTHER]}),gh));eq([out.code,JSON.parse(out.text)],[1,{resolved:1}]);for(const key of ["repo","pr","user"]){const bad=new CliRunner();bad.fail.add(key);const err=capture("stderr",()=>main(CONFIRM,INPUT,bad));equal(err.code,1);equal(err.text,"resolve-threads: github_read_failed\n");assert.doesNotMatch(err.text,/ghp_/);}const bad=new CliRunner();bad.fetchValue={data:{}};equal(capture("stderr",()=>main(CONFIRM,INPUT,bad)).text,"resolve-threads: github_response_invalid\n");});
test("CLI bounds stdin/stdout/stderr before JSON",()=>{const input=new CliRunner(),err=capture("stderr",()=>main(CONFIRM,"x".repeat(IN_MAX+1),input));eq([err.code,input.calls.length,err.text],[1,0,"resolve-threads: invalid_input\n"]);const out=new CliRunner();out.override.set("repo",{code:0,stdout:"{"+"x".repeat(OUT_MAX),stderr:""});equal(capture("stderr",()=>main(CONFIRM,INPUT,out)).text,"resolve-threads: github_response_too_large\n");const stderr=new CliRunner();stderr.override.set("repo",{code:1,stdout:"",stderr:"x".repeat(ERR_MAX+1)});equal(capture("stderr",()=>main(CONFIRM,INPUT,stderr)).text,"resolve-threads: github_response_too_large\n");});
test("CLI compensates raced human reply",()=>{const gh=new CliRunner();gh.replyOnResolve.add("PRRT_1");const out=capture("stdout",()=>main(CONFIRM,INPUT,gh));eq([out.code,JSON.parse(out.text),gh.nodes[0]!.isResolved],[1,{resolved:0},false]);equal(gh.calls.filter(args=>args.includes(`query=${UNRESOLVE}`)).length,1);});
type Outcome={readonly kind:"success"|"failure"|"ambiguous";readonly humanReply?:boolean};
class AsyncFixture implements ThreadPublicationRunner{readonly calls:string[][]=[];readonly writes:string[]=[];readonly nodes:ReturnType<typeof raw>[];readonly outcomes:Outcome[]=[];readonly unresolveOutcomes:Outcome[]=[];fetches=0;failFetchAt=0;repoValue:unknown={owner:"acme",repo:"repo"};constructor(bodies:string[]=[marker(FP)]){this.nodes=bodies.map((body,index)=>raw(`PRRT_${index+1}`,body));}readonly read={run:(args:string[]):GhResult=>{this.calls.push([...args]);if(same(args,REPO_ARGS))return{code:0,stdout:JSON.stringify(this.repoValue),stderr:""};if(!same(args,FETCH_ARGS))throw new Error("unknown fake read");this.fetches++;if(this.fetches===this.failFetchAt)throw new Error("ghp_secret");return{code:0,stdout:JSON.stringify(graph(this.nodes)),stderr:""};}};readonly write={run:async(args:string[],stdin:string):Promise<ThreadWriteResult>=>{equal(stdin,"");const id=args.at(-1)?.replace("threadId=","")??"",undo=args.includes(`query=${UNRESOLVE}`),document=undo?UNRESOLVE:RESOLVE;eq(args,["api","graphql","-f",`query=${document}`,"-f",`threadId=${id}`]);this.writes.push(`${undo?"unresolve":"resolve"}:${id}`);const outcome=(undo?this.unresolveOutcomes:this.outcomes).shift()??{kind:"success"};if(outcome.kind!=="failure"){const node=this.nodes.find(value=>value.id===id);if(node){node.isResolved=!undo;if(outcome.humanReply)node.comments.nodes.push(comment("human","reply"));}}if(outcome.kind==="success"){const key=undo?"unresolveReviewThread":"resolveReviewThread";return{code:0,stdout:JSON.stringify({data:{[key]:{thread:{id,isResolved:!undo}}}}),stderr:""};}return{code:1,stdout:outcome.kind==="ambiguous"?"{malformed":"",stderr:"ghp_secret"};}};}
const resolve=(runner:AsyncFixture,beforeMutation:()=>void|Promise<void>=()=>{})=>resolveStaleThreads({runner,pr:PR,ownerLogin:SELF,locale:"pt-BR",staleFingerprints:[FP],beforeMutation});
test("publisher empty set is frozen zero-I/O",async()=>{const runner=new AsyncFixture(),value=await resolveStaleThreads({runner,pr:0,ownerLogin:"",locale:"pt-BR",staleFingerprints:[],beforeMutation:()=>{throw new Error("unused");}});eq(value,{resolved:0,failed:0});assert.ok(Object.isFrozen(value));eq([runner.calls,runner.writes],[[],[]]);});
test("publisher reconciles ambiguous success",async()=>{const runner=new AsyncFixture();runner.outcomes.push({kind:"ambiguous"});const value=await resolve(runner);eq(value,{resolved:1,failed:0});eq(runner.writes,["resolve:PRRT_1"]);eq(runner.calls.map(args=>args[0]==="repo"?"repo":"fetch"),["repo","fetch","fetch","fetch"]);assert.ok(Object.isFrozen(value));});
test("publisher compensates human-reply TOCTOU",async()=>{const runner=new AsyncFixture();runner.outcomes.push({kind:"ambiguous",humanReply:true});runner.unresolveOutcomes.push({kind:"ambiguous"});eq(await resolve(runner),{resolved:0,failed:1});eq(runner.writes,["resolve:PRRT_1","unresolve:PRRT_1"]);equal(runner.fetches,5);equal(runner.nodes[0]!.isResolved,false);});
test("publisher preserves prior count on later failures",async()=>{for(const mode of ["before","live","post"] as const){const runner=new AsyncFixture([marker(FP),marker(FP)]);if(mode==="live")runner.failFetchAt=4;if(mode==="post")runner.failFetchAt=5;let calls=0;const value=await resolve(runner,()=>{calls++;if(mode==="before"&&calls===2)throw new Error("stop");});eq(value,{resolved:1,failed:1},mode);assert.ok(Object.isFrozen(value));}});
test("publisher rejects owner shape and truncation",async()=>{const extra=new AsyncFixture();extra.repoValue={owner:{id:"MDQ6VXNlcjE="},repo:"repo"};eq(await resolve(extra),{resolved:0,failed:1});const cut=new AsyncFixture();cut.read.run=((args:string[])=>same(args,REPO_ARGS)?{code:0,stdout:JSON.stringify({owner:"acme",repo:"repo"}),stderr:""}:{code:0,stdout:JSON.stringify(graph(cut.nodes,true)),stderr:""}) as GhRunner["run"];eq(await resolve(cut),{resolved:0,failed:1});});
```

- [ ] **Step 2: Run the focused test and observe RED.**

```sh
node --test plugins/lgtm/tests/threads.test.ts
```

Expect exit `1`, `# fail 1` or more, and a missing export such as `UNRESOLVE_REVIEW_THREAD_MUTATION`; no test invokes live `gh`.

- [ ] **Step 3: Replace `plugins/lgtm/scripts/lib/threads.ts` with this complete implementation.**

```ts
import {parseFindingMarkers,parseMarkers} from "./fingerprint.ts";import {SUPPORTED_LOCALES,type Locale} from "./invocation.ts";
export const REVIEW_THREADS_QUERY=`query ReviewThreads($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $number) {
    reviewThreads(first: 100) { nodes { id isResolved isOutdated comments(first: 50) { nodes { author { login } body } pageInfo { hasNextPage } } } pageInfo { hasNextPage } }
  } }
}`;
export const RESOLVE_REVIEW_THREAD_MUTATION=`mutation ResolveReviewThread($threadId: ID!) { resolveReviewThread(input: { threadId: $threadId }) { thread { id isResolved } } }`;
export const UNRESOLVE_REVIEW_THREAD_MUTATION=`mutation UnresolveReviewThread($threadId: ID!) { unresolveReviewThread(input: { threadId: $threadId }) { thread { id isResolved } } }`;
export interface ReviewThreadComment{readonly authorLogin:string|null;readonly body:string}export interface ReviewThread{readonly id:string;readonly isResolved:boolean;readonly isOutdated:boolean;readonly comments:readonly ReviewThreadComment[]}
export class ThreadsParseError extends Error{constructor(){super("invalid_github_thread_response");this.name="ThreadsParseError";}}
export const MAX_REVIEW_THREADS=100,MAX_THREAD_COMMENTS=50,MAX_THREAD_BODY_CHARS=1_000_000;
const ID=/^[A-Za-z0-9_=-]{1,256}$/,LOGIN=/^[A-Za-z0-9][A-Za-z0-9-]*(?:\[bot\])?$/;
const invalid=():never=>{throw new ThreadsParseError();};
function closed(value:unknown,keys:readonly string[]):Record<string,unknown>{if(typeof value!=="object"||value===null||Array.isArray(value))return invalid();const record=value as Record<string,unknown>;if(Object.keys(record).sort().join("\0")!==[...keys].sort().join("\0"))return invalid();return record;}
function text(value:unknown,max:number,pattern?:RegExp):string{if(typeof value!=="string"||value.length<1||value.length>max||value.includes("\0")||(pattern!==undefined&&!pattern.test(value)))return invalid();return value;}
function bool(value:unknown):boolean{if(typeof value!=="boolean")return invalid();return value;}
function page(value:unknown):void{const pageInfo=closed(value,["hasNextPage"]);if(typeof pageInfo.hasNextPage!=="boolean"||pageInfo.hasNextPage)return invalid();}
function parseComment(value:unknown):ReviewThreadComment{const item=closed(value,["author","body"]),author=item.author===null?null:closed(item.author,["login"]),authorLogin=author===null?null:text(author.login,100,LOGIN);if(typeof item.body!=="string"||item.body.length>MAX_THREAD_BODY_CHARS||item.body.includes("\0"))return invalid();return Object.freeze({authorLogin,body:item.body});}
function parseThread(value:unknown):ReviewThread{const item=closed(value,["id","isResolved","isOutdated","comments"]),connection=closed(item.comments,["nodes","pageInfo"]);page(connection.pageInfo);if(!Array.isArray(connection.nodes)||connection.nodes.length>MAX_THREAD_COMMENTS)return invalid();return Object.freeze({id:text(item.id,256,ID),isResolved:bool(item.isResolved),isOutdated:bool(item.isOutdated),comments:Object.freeze(connection.nodes.map(parseComment))});}
export function parseThreads(value:unknown):ReviewThread[]{const root=closed(value,["data"]),data=closed(root.data,["repository"]),repository=closed(data.repository,["pullRequest"]),pullRequest=closed(repository.pullRequest,["reviewThreads"]),connection=closed(pullRequest.reviewThreads,["nodes","pageInfo"]);page(connection.pageInfo);if(!Array.isArray(connection.nodes)||connection.nodes.length>MAX_REVIEW_THREADS)return invalid();const result=connection.nodes.map(parseThread);if(new Set(result.map(item=>item.id)).size!==result.length)return invalid();return Object.freeze(result) as unknown as ReviewThread[];}
function parseMutation(value:unknown,field:"resolveReviewThread"|"unresolveReviewThread",requestedId:string,expected:boolean):true{if(!ID.test(requestedId))return invalid();const root=closed(value,["data"]),data=closed(root.data,[field]),mutation=closed(data[field],["thread"]),node=closed(mutation.thread,["id","isResolved"]);if(node.id!==requestedId||node.isResolved!==expected)return invalid();return true;}
export function parseResolvedThread(value:unknown,requestedId:string):true{return parseMutation(value,"resolveReviewThread",requestedId,true);}export function parseUnresolvedThread(value:unknown,requestedId:string):true{return parseMutation(value,"unresolveReviewThread",requestedId,false);}
export function isResolvable(thread:ReviewThread,stale:ReadonlySet<string>,self:string):boolean;
export function isResolvable(thread:ReviewThread,stale:ReadonlySet<string>,self:string,locale:Locale):boolean;
export function isResolvable(thread:ReviewThread,stale:ReadonlySet<string>,self:string,locale?:Locale):boolean{try{if(!thread||!ID.test(thread.id)||thread.isResolved||!Array.isArray(thread.comments)||thread.comments.length<1||thread.comments.length>MAX_THREAD_COMMENTS||!LOGIN.test(self)||self.length>100||(locale!==undefined&&!SUPPORTED_LOCALES.includes(locale)))return false;if(!thread.comments.every(item=>item&&item.authorLogin===self&&typeof item.body==="string"&&item.body.length<=MAX_THREAD_BODY_CHARS))return false;const body=thread.comments[0]!.body;if(locale===undefined)return parseMarkers(body).some(fingerprint=>stale.has(fingerprint));return parseFindingMarkers(body).some(found=>stale.has(found.fingerprint)&&(found.version==="v1"||found.locale===locale));}catch{return false;}}
```

- [ ] **Step 4: Replace `plugins/lgtm/scripts/resolve-threads.ts` with this complete implementation.**

```ts
import {readFileSync} from "node:fs";import {SpawnGhRunner,type GhResult,type GhRunner} from "./lib/gh.ts";import {SUPPORTED_LOCALES,type Locale} from "./lib/invocation.ts";import {REVIEW_THREADS_QUERY as QUERY,RESOLVE_REVIEW_THREAD_MUTATION as RESOLVE,UNRESOLVE_REVIEW_THREAD_MUTATION as UNRESOLVE,ThreadsParseError,isResolvable,parseResolvedThread,parseThreads,parseUnresolvedThread,type ReviewThread} from "./lib/threads.ts";
export const MAX_GH_THREAD_STDOUT_BYTES=4*1024*1024,MAX_GH_THREAD_STDERR_BYTES=256*1024,MAX_THREAD_STDIN_BYTES=4*1024*1024,MAX_STALE_FINGERPRINTS=10_000;
const FP=/^[0-9a-f]{12}$/,LOGIN=/^[A-Za-z0-9][A-Za-z0-9-]*(?:\[bot\])?$/,OWNER=/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/,REPO=/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
type StableCode="invalid_input"|"github_read_failed"|"github_response_invalid"|"github_response_too_large"|"thread_resolution_failed";
class Boundary extends Error{readonly code:StableCode;constructor(code:StableCode){super(code);this.name="Boundary";this.code=code;}}
const fail=(code:string,status:number)=>(process.stderr.write(`resolve-threads: ${code}\n`),status),frozen=(resolved:number,failed:number):Readonly<ThreadResolutionResult>=>Object.freeze({resolved,failed});
function checkArgv(argv:string[]):number{if(argv.length>1||argv.some(value=>value!=="--confirm"))return fail("usage: resolve-threads.ts --confirm (reads aggregate.ts JSON on stdin)",2);if(!argv.includes("--confirm"))return fail("refusing to run without --confirm; this mutates GitHub review threads",1);return 0;}
function obj(v:unknown,keys:readonly string[]):Record<string,unknown>{if(typeof v!=="object"||v===null||Array.isArray(v))throw new Boundary("github_response_invalid");const r=v as Record<string,unknown>;if(Object.keys(r).sort().join("\0")!==[...keys].sort().join("\0"))throw new Boundary("github_response_invalid");return r;}
function result(v:unknown):GhResult{const r=obj(v,["code","stdout","stderr"]);if(!Number.isInteger(r.code)||(r.code as number)<0||(r.code as number)>255||typeof r.stdout!=="string"||typeof r.stderr!=="string")throw new Boundary("github_response_invalid");if(Buffer.byteLength(r.stdout)>MAX_GH_THREAD_STDOUT_BYTES||Buffer.byteLength(r.stderr)>MAX_GH_THREAD_STDERR_BYTES)throw new Boundary("github_response_too_large");return r as unknown as GhResult;}
function jsonResult(v:unknown):unknown{const r=result(v);if(r.code!==0)throw new Boundary("github_read_failed");try{return JSON.parse(r.stdout) as unknown;}catch{throw new Boundary("github_response_invalid");}}
function json(r:GhRunner,args:string[]):unknown{try{return jsonResult(r.run([...args]));}catch(e){if(e instanceof Boundary)throw e;throw new Boundary("github_read_failed");}}
function repo(v:unknown):{owner:string;repo:string}{const r=obj(v,["owner","repo"]);if(typeof r.owner!=="string"||!OWNER.test(r.owner)||typeof r.repo!=="string"||!REPO.test(r.repo)||r.repo==="."||r.repo==="..")throw new Boundary("github_response_invalid");return{owner:r.owner,repo:r.repo};}
function pr(v:unknown):number{const r=obj(v,["number"]);if(!Number.isSafeInteger(r.number)||(r.number as number)<1)throw new Boundary("github_response_invalid");return r.number as number;}
function self(v:unknown):string{const r=obj(v,["login"]);if(typeof r.login!=="string"||r.login.length>100||!LOGIN.test(r.login))throw new Boundary("github_response_invalid");return r.login;}
function request(stdin:string):{stale:Set<string>;locale:Locale}{if(Buffer.byteLength(stdin)>MAX_THREAD_STDIN_BYTES)throw new Boundary("invalid_input");let v:unknown;try{v=JSON.parse(stdin);}catch{throw new Boundary("invalid_input");}if(typeof v!=="object"||v===null||Array.isArray(v))throw new Boundary("invalid_input");const r=v as Record<string,unknown>,list=r.toResolve,locale=r.locale??"pt-BR";if(!Array.isArray(list)||list.length>MAX_STALE_FINGERPRINTS||!list.every(x=>typeof x==="string"&&FP.test(x))||!SUPPORTED_LOCALES.includes(locale as Locale))throw new Boundary("invalid_input");return{stale:new Set(list),locale:locale as Locale};}
const REPO_ARGS=["repo","view","--json","owner,name","--jq","{owner: .owner.login, repo: .name}"];
const query=(owner:string,r:string,n:number)=>["api","graphql","-f",`query=${QUERY}`,"-f",`owner=${owner}`,"-f",`repo=${r}`,"-F",`number=${n}`],mutation=(doc:string,id:string)=>["api","graphql","-f",`query=${doc}`,"-f",`threadId=${id}`];
function threads(r:GhRunner,args:string[]):ReviewThread[]{try{return parseThreads(json(r,args));}catch(e){if(e instanceof Boundary)throw e;if(e instanceof ThreadsParseError)throw new Boundary("github_response_invalid");throw new Boundary("github_read_failed");}}
function inspect(v:unknown,id:string,resolved:boolean):boolean{try{const r=result(v);if(r.code!==0)return false;const parsed=JSON.parse(r.stdout) as unknown;return resolved?parseResolvedThread(parsed,id):parseUnresolvedThread(parsed,id);}catch{return false;}}
function unsafe(t:ReviewThread|undefined,stale:ReadonlySet<string>,login:string,locale:Locale):boolean{return t?.isResolved===true&&!isResolvable(Object.freeze({...t,isResolved:false}),stale,login,locale);}
export interface ThreadWriteResult{readonly code:number;readonly stdout:string;readonly stderr:string}export interface ThreadWriteRunner{run(args:string[],stdin:string):Promise<ThreadWriteResult>}export interface ThreadPublicationRunner{readonly read:GhRunner;readonly write:ThreadWriteRunner}export interface ThreadResolutionResult{readonly resolved:number;readonly failed:number}export interface ResolveStaleThreadsInput{readonly runner:ThreadPublicationRunner;readonly pr:number;readonly ownerLogin:string;readonly locale:Locale;readonly staleFingerprints:readonly string[];readonly beforeMutation:()=>void|Promise<void>}
function valid(i:ResolveStaleThreadsInput|null|undefined):Set<string>|null{if(!i||!Number.isSafeInteger(i.pr)||i.pr<1||typeof i.ownerLogin!=="string"||i.ownerLogin.length>100||!LOGIN.test(i.ownerLogin)||!SUPPORTED_LOCALES.includes(i.locale)||!Array.isArray(i.staleFingerprints)||i.staleFingerprints.length>MAX_STALE_FINGERPRINTS||!i.staleFingerprints.every(x=>typeof x==="string"&&FP.test(x)))return null;return new Set(i.staleFingerprints);}
async function asyncWrite(input:ResolveStaleThreadsInput,doc:string,id:string,resolved:boolean):Promise<void>{let v:unknown;try{v=await input.runner.write.run(mutation(doc,id),"");}catch{v=null;}inspect(v,id,resolved);}
export async function resolveStaleThreads(i:ResolveStaleThreadsInput):Promise<Readonly<ThreadResolutionResult>>{if(Array.isArray(i?.staleFingerprints)&&i.staleFingerprints.length===0)return frozen(0,0);const stale=valid(i);if(stale===null||stale.size===0)return frozen(0,Math.max(1,i?.staleFingerprints?.length??1));let owner:string,r:string,initial:ReviewThread[];try{({owner,repo:r}=repo(json(i.runner.read,REPO_ARGS)));initial=threads(i.runner.read,query(owner,r,i.pr));}catch{return frozen(0,stale.size);}const eligible=initial.filter(t=>isResolvable(t,stale,i.ownerLogin,i.locale));let resolved=0,failed=0;for(let x=0;x<eligible.length;x++){const c=eligible[x]!;try{await i.beforeMutation();const b=threads(i.runner.read,query(owner,r,i.pr)).find(t=>t.id===c.id);if(b===undefined||!isResolvable(b,stale,i.ownerLogin,i.locale))continue;await asyncWrite(i,RESOLVE,c.id,true);const a=threads(i.runner.read,query(owner,r,i.pr)).find(t=>t.id===c.id);if(unsafe(a,stale,i.ownerLogin,i.locale)){const before=threads(i.runner.read,query(owner,r,i.pr)).find(t=>t.id===c.id);if(unsafe(before,stale,i.ownerLogin,i.locale)){await asyncWrite(i,UNRESOLVE,c.id,false);threads(i.runner.read,query(owner,r,i.pr));}failed++;continue;}if(a?.isResolved===true)resolved++;else failed++;}catch{return frozen(resolved,failed+eligible.length-x);}}return frozen(resolved,failed);}
function syncWrite(r:GhRunner,doc:string,id:string,resolved:boolean):void{let v:unknown;try{v=r.run(mutation(doc,id));}catch{v=null;}inspect(v,id,resolved);}
export function main(argv:string[],stdinText:string,r:GhRunner=new SpawnGhRunner()):number{const gate=checkArgv(argv);if(gate)return gate;let p:{stale:Set<string>;locale:Locale};try{p=request(stdinText);}catch(e){return fail(e instanceof Boundary?e.code:"invalid_input",1);}if(p.stale.size===0){process.stdout.write('{"resolved":0}\n');return 0;}let owner:string,repository:string,n:number,login:string,initial:ReviewThread[];try{({owner,repo:repository}=repo(json(r,REPO_ARGS)));n=pr(json(r,["pr","view","--json","number"]));login=self(json(r,["api","user","--jq","{login: .login}"]));initial=threads(r,query(owner,repository,n));}catch(e){return fail(e instanceof Boundary?e.code:"github_read_failed",1);}const eligible=initial.filter(t=>isResolvable(t,p.stale,login,p.locale));let resolved=0,failed=0,code:StableCode="thread_resolution_failed";for(let x=0;x<eligible.length;x++){const c=eligible[x]!;try{const b=threads(r,query(owner,repository,n)).find(t=>t.id===c.id);if(b===undefined||!isResolvable(b,p.stale,login,p.locale))continue;syncWrite(r,RESOLVE,c.id,true);const a=threads(r,query(owner,repository,n)).find(t=>t.id===c.id);if(unsafe(a,p.stale,login,p.locale)){const before=threads(r,query(owner,repository,n)).find(t=>t.id===c.id);if(unsafe(before,p.stale,login,p.locale)){syncWrite(r,UNRESOLVE,c.id,false);threads(r,query(owner,repository,n));}failed++;continue;}if(a?.isResolved===true)resolved++;else failed++;}catch(e){failed+=eligible.length-x;code=e instanceof Boundary?e.code:"github_read_failed";break;}}process.stdout.write(`${JSON.stringify({resolved})}\n`);if(failed){fail(code,1);return 1;}return 0;}
if(import.meta.main){const argv=process.argv.slice(2),gate=checkArgv(argv);process.exit(gate||main(argv,readFileSync(0,"utf8")));}
```

- [ ] **Step 5: Run focused, full, and manifest gates.**

```sh
node --test plugins/lgtm/tests/threads.test.ts
npm test
npm run validate
```

Expect exit `0`; TAP prints `# fail 0`, coverage meets 95% lines/functions, and validation prints `All marketplace and plugin manifests are valid.` Validation is manifest-only.

- [ ] **Step 6: Run mechanical safety and grounding scans.**

```sh
rg -n 'constructor\s*\([^)]*(public|private|protected|readonly)|from .*\.js|shell\s*:\s*true|process\.(stdout|stderr)\.write\([^)]*\.(stdout|stderr)' plugins/lgtm/scripts/resolve-threads.ts plugins/lgtm/scripts/lib/threads.ts plugins/lgtm/tests/threads.test.ts
rg -n 'pageInfo \{ hasNextPage \}|owner=|repo=|number=|UNRESOLVE_REVIEW_THREAD_MUTATION' plugins/lgtm/scripts/resolve-threads.ts plugins/lgtm/scripts/lib/threads.ts plugins/lgtm/tests/threads.test.ts
wc -c .newton/specs/2026-08-20-lgtm-review-automation/005-thread-resolution-safety.md
```

Expect the first scan to exit `1` with no output; the second shows connection metadata, all variables, and compensation. `wc` is below `32768`.

- [ ] **Step 7: Verify an empty staging boundary, stage exactly the three frontmatter paths, verify, and commit.**

```sh
git diff --cached --name-only
git add plugins/lgtm/scripts/resolve-threads.ts plugins/lgtm/scripts/lib/threads.ts plugins/lgtm/tests/threads.test.ts
git diff --cached --name-only
git commit -m "feat(lgtm): resolve stale threads safely"
```

Stop unless the first output is empty. The second lists exactly the three paths; commit exits `0` with the shown subject and `3 files changed`.
