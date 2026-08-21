---
task: 8
slug: end-to-end-verification
requires: [7]
status: pending
model: sonnet
effort: high
files:
  - plugins/lgtm/tests/review-flow.test.ts
---

# Task Eight — End-to-End Verification

## Goal

Add a fixture-driven, test-only E2E suite at `plugins/lgtm/tests/review-flow.test.ts` through
the real `parseInvocation` → `parseAgentResult` → `buildAggregate` →
`createPublicationPlan` → `renderPreview` → `publishPlan` pipeline with an
injected `PublicationRunner`. Change no production file/dependency and make no
live GitHub, network, shell, credential, or Markdown-skill call.

## Interfaces

Contracts use `code`, never `exitCode`:

```ts
type Criterion="spec"|"security"|"quality"|"patterns"|"performance";
type Severity="critical"|"high"|"medium"|"low";
interface Finding{criterion:Criterion;severity:Severity;path:string;line:number;side:"LEFT"|"RIGHT";message:string;provenance?:`written-rule:${string}`|`repo-precedent:${string}`|"general-practice"}
interface AgentResult{criterion:Criterion;findings:Finding[];questions:{id:string;text:string;blocks:string[]}[]}
interface UnansweredQuestion{readonly criterion:Criterion;readonly id:string;readonly text:string;readonly blocks:readonly string[]}
interface PublicationRunner {
  readonly read:{run(args:string[]):{code:number;stdout:string;stderr:string}};
  readonly write:{run(args:string[],stdin:string):Promise<{code:number;stdout:string;stderr:string}>};
}
```

Import `FileDiff`/`parseDiff` from `hunks.ts`, write `GhResult` from
`submit-review.ts`, `GhResult as ReadResult` from `gh.ts`, locale-aware markers,
and real thread constants. `task7OutputContractFixture` is a pure oracle, never a skill entry point.

## Steps

- [ ] **Write this complete RED file.** Its sentinel fails after every
  mandatory export compiles and is used.

  ```ts
  import assert from "node:assert/strict";
  import test from "node:test";
  import {buildAggregate} from "../scripts/aggregate.ts";
  import {fingerprint,marker} from "../scripts/lib/fingerprint.ts";
  import type {GhResult as ReadResult} from "../scripts/lib/gh.ts";
  import {parseDiff,type FileDiff} from "../scripts/lib/hunks.ts";
  import {parseInvocation,type InvocationOptions,type Locale} from "../scripts/lib/invocation.ts";
  import {createPublicationPlan,renderPreview,type PublicationPlan,type UnansweredQuestion} from "../scripts/lib/publication-plan.ts";
  import {REVIEW_THREADS_QUERY as QUERY,RESOLVE_REVIEW_THREAD_MUTATION as RESOLVE} from "../scripts/lib/threads.ts";
  import {parseAgentResult} from "../scripts/lib/validate-findings.ts";
  import {publishPlan,type GhResult,type PublicationResult,type PublicationRunner} from "../scripts/submit-review.ts";

  const PR=73,HEAD="0123456789abcdef0123456789abcdef01234567";
  const DIFF:readonly FileDiff[]=parseDiff("diff --git a/a.bin b/a.bin\nBinary files a/a.bin and b/a.bin differ\n");
  test("RED sentinel after the complete Task 8 pipeline", async () => {
    const options:Readonly<InvocationOptions>=parseInvocation([String(PR)]),locale:Locale=options.locale;
    const results=(["spec","security","quality","patterns","performance"] as const).map(criterion=>parseAgentResult({criterion,findings:[],questions:[]}));
    const finding=parseAgentResult({criterion:"spec",findings:[{criterion:"spec",severity:"low",path:"src/a.ts",line:99,side:"RIGHT",message:"unused marker fixture"}],questions:[]}).findings[0]!;
    assert.ok(marker(locale,fingerprint(locale,finding)));assert.ok(QUERY&&RESOLVE);
    const aggregate=buildAggregate({results,existingComments:[],unverifiedCount:0,locale}),questions:readonly UnansweredQuestion[]=[];
    const plan:PublicationPlan=createPublicationPlan(options,aggregate,DIFF,questions),reviews:Record<string,unknown>[]=[];
    const runner:PublicationRunner={read:{run(args:string[]):ReadResult{const value=JSON.stringify(args);if(value===JSON.stringify(["api","user","--jq","{login: .login}"]))return{code:0,stdout:'{"login":"self"}',stderr:""};if(args[3]?.endsWith("/comments"))return{code:0,stdout:"[]",stderr:""};if(args[3]?.endsWith("/reviews"))return{code:0,stdout:JSON.stringify(reviews),stderr:""};throw new Error("closed RED read");}},write:{async run(args:string[],stdin:string):Promise<GhResult>{assert.deepEqual(args,["api","--method","POST",`repos/{owner}/{repo}/pulls/${PR}/reviews`,"--input","-"]);const body=(JSON.parse(stdin) as {body:string}).body;reviews.push({id:200,body,html_url:`https://github.com/acme/repo/pull/${PR}#pullrequestreview-200`,author_login:"self",commit_id:HEAD,state:"APPROVED"});return{code:0,stdout:"{}",stderr:""};}}};
    assert.ok(renderPreview(plan));const result:PublicationResult=await publishPlan(plan,HEAD,runner);assert.equal(result.status,"completed");
    assert.fail("TASK_8_REPLACE_SENTINEL");
  });
  ```

- [ ] Run `node --test plugins/lgtm/tests/review-flow.test.ts`. Expect exit `1`,
  the sentinel assertion, `# pass 0`, and `# fail 1`.

- [ ] **Replace only that file with this complete GREEN suite.** Runtime
  deviations add safe script text/markers, never finding rewrites; happy paths
  compare every plan-owned byte.

  ```ts
  import assert from "node:assert/strict";
  import test from "node:test";
  import {buildAggregate} from "../scripts/aggregate.ts";
  import {fingerprint,marker} from "../scripts/lib/fingerprint.ts";
  import type {GhResult as ReadResult} from "../scripts/lib/gh.ts";
  import {parseDiff,type FileDiff} from "../scripts/lib/hunks.ts";
  import {parseInvocation,type InvocationOptions,type Locale} from "../scripts/lib/invocation.ts";
  import {createPublicationPlan,renderPreview,type PublicationPlan,type UnansweredQuestion} from "../scripts/lib/publication-plan.ts";
  import {REVIEW_THREADS_QUERY as QUERY,RESOLVE_REVIEW_THREAD_MUTATION as RESOLVE} from "../scripts/lib/threads.ts";
  import {parseAgentResult} from "../scripts/lib/validate-findings.ts";
  import {publishPlan,type GhResult,type PublicationResult,type PublicationRunner} from "../scripts/submit-review.ts";

  const PR = 73;
  const HEAD = "0123456789abcdef0123456789abcdef01234567";
  const SELF = "lgtm-bot";
  const SUMMARY_URL = `https://github.com/acme/repo/pull/${PR}#discussion_r100`;
  const REVIEW_URL = `https://github.com/acme/repo/pull/${PR}#pullrequestreview-200`;
  const LOCALES = ["pt-BR", "en-US", "es-AR"] as const;
  const COLORS = { critical: "red", high: "orange", medium: "yellow", low: "blue" } as const;
  const LEAKS = ["FAKE_TOKEN_CWE_798", "STACK_SENTINEL_CWE_209", "INTERNAL_CWE_532", "UNVALIDATED_PR_BODY"] as const;
  const NORMAL: readonly FileDiff[] = parseDiff([
    "diff --git a/src/review.ts b/src/review.ts", "--- a/src/review.ts", "+++ b/src/review.ts",
    "@@ -1 +1,5 @@", " export const stable = true;", "+critical", "+high", "+medium", "+low", "",
  ].join("\n"));
  const BINARY: readonly FileDiff[] = parseDiff("diff --git a/assets/logo.bin b/assets/logo.bin\nBinary files a/assets/logo.bin and b/assets/logo.bin differ\n");

  const same = (a: readonly string[], b: readonly string[]): boolean => JSON.stringify(a) === JSON.stringify(b);
  const readOk = (stdout: string): ReadResult => Object.freeze({ code: 0, stdout, stderr: "" });
  const writeOk = (stdout = "{}"): GhResult => Object.freeze({ code: 0, stdout, stderr: "" });
  const writeBad = (): GhResult => Object.freeze({ code: 1, stdout: "", stderr: LEAKS.join(" ") });
  const badge = (criterion: string, severity: keyof typeof COLORS): string =>
    `![${criterion} ${severity}](https://img.shields.io/badge/${severity}-${COLORS[severity]}?style=for-the-badge&label=${criterion})`;

  function raw(locale: Locale, unsafe?: string): unknown[] {
    return [
      { criterion: "spec", findings: [{ criterion: "spec", severity: "critical", path: "src/review.ts", line: 2, side: "RIGHT", message: locale + " critical code `dangerous()`" }], questions: [] },
      { criterion: "security", findings: [{ criterion: "security", severity: "high", path: "src/review.ts", line: 3, side: "RIGHT", message: unsafe ?? locale + " high validated text" }], questions: [{ id: "security-policy", text: locale + " policy owner?", blocks: ["0"] }] },
      { criterion: "quality", findings: [{ criterion: "quality", severity: "medium", path: "src/review.ts", line: 4, side: "RIGHT", message: locale + " medium finding" }], questions: [] },
      { criterion: "patterns", findings: [{ criterion: "patterns", severity: "low", path: "src/review.ts", line: 5, side: "RIGHT", message: locale + " low finding" }], questions: [] },
      { criterion: "performance", findings: [{ criterion: "performance", severity: "low", path: "src/review.ts", line: 99, side: "RIGHT", message: locale + " unanchored full message" }], questions: [] },
    ];
  }

  function staleBody(locale: Locale): string {
    const finding = parseAgentResult({ criterion: "spec", findings: [{ criterion: "spec", severity: "low", path: "src/review.ts", line: 5, side: "RIGHT", message: locale + " obsolete finding" }], questions: [] }).findings[0]!;
    return locale + " stale thread\n\n" + marker(locale, fingerprint(locale, finding));
  }

  function compose(argv: readonly string[], files: readonly FileDiff[] = NORMAL, unsafe?: string) {
    const invocation: Readonly<InvocationOptions> = parseInvocation(argv);
    const parsed = raw(invocation.locale, unsafe).map(value => parseAgentResult(value));
    const unanswered: readonly UnansweredQuestion[] = invocation.auto
      ? parsed.flatMap(result => result.questions.map(question => ({ criterion: result.criterion, id: question.id, text: question.text, blocks: [...question.blocks] })))
      : [];
    const stale = staleBody(invocation.locale);
    const aggregate = buildAggregate({ results: parsed, existingComments: [stale], unverifiedCount: unanswered.length, locale: invocation.locale });
    const plan: PublicationPlan = createPublicationPlan(invocation, aggregate, files, unanswered);
    return { invocation, parsed, aggregate, plan, preview: renderPreview(plan), stale } as const;
  }

  type Failure="summary"|"review"|"threads"|"snapshot-throw";
  type Comment=Readonly<{id:number;body:string;html_url:string;author_login:string;commit_id:string;path:string;line:null;side:null;subject_type:"file";in_reply_to_id:number|null}>;
  type Review=Readonly<{id:number;body:string;html_url:string;author_login:string;commit_id:string;state:"COMMENTED"}>;
  type Event=Readonly<{kind:"read"|"write";args:readonly string[];stdin:string}>;
  type State=Readonly<{comments:readonly Comment[];reviews:readonly Review[];threadResolved:boolean;transcript:readonly Event[];failures:readonly Failure[];nextComment:number;nextReview:number}>;

  class ClosedPublicationRunner implements PublicationRunner {
    #state: State;
    readonly #threadBody: string;

    constructor(threadBody: string, failures: readonly Failure[] = []) {
      this.#threadBody = threadBody;
      this.#state = Object.freeze({
        comments: Object.freeze([{ id: 90, body: threadBody, html_url: `https://github.com/acme/repo/pull/${PR}#discussion_r90`, author_login: SELF, commit_id: HEAD, path: "src/review.ts", line: null, side: null, subject_type: "file", in_reply_to_id: null }]),
        reviews: Object.freeze([]), threadResolved: false, transcript: Object.freeze([]), failures: Object.freeze([...failures]), nextComment: 100, nextReview: 200,
      });
    }

    get state(): State { return this.#state; }
    readonly read = Object.freeze({ run: (args: string[]): ReadResult => this.#read(args) });
    readonly write = Object.freeze({ run: async (args: string[], stdin: string): Promise<GhResult> => this.#write(args, stdin) });

    #replace(patch: Partial<State>): void { this.#state = Object.freeze({ ...this.#state, ...patch }); }
    #record(kind: "read" | "write", args: readonly string[], stdin = ""): void {
      this.#replace({ transcript: Object.freeze([...this.#state.transcript, Object.freeze({ kind, args: Object.freeze([...args]), stdin })]) });
    }
    #fail(stage: Failure): boolean {
      const index = this.#state.failures.indexOf(stage);
      if (index < 0) return false;
      this.#replace({ failures: Object.freeze(this.#state.failures.filter((_, item) => item !== index)) });
      return true;
    }
    #read(args: string[]): ReadResult {
      this.#record("read", args);
      if (same(args, ["api", "user", "--jq", "{login: .login}"])) {
        if (this.#fail("snapshot-throw")) throw new Error(LEAKS.join(" "));
        return readOk(JSON.stringify({ login: SELF }));
      }
      if (same(args, ["api", "--paginate", "--slurp", `repos/{owner}/{repo}/pulls/${PR}/comments`, "--jq", "map(.[]) | map({id,body,html_url,author_login:.user.login,commit_id,path,line,side,subject_type,in_reply_to_id})"])) return readOk(JSON.stringify(this.#state.comments));
      if (same(args, ["api", "--paginate", "--slurp", `repos/{owner}/{repo}/pulls/${PR}/reviews`, "--jq", "map(.[]) | map({id,body,html_url,author_login:.user.login,commit_id,state})"])) return readOk(JSON.stringify(this.#state.reviews));
      if (same(args, ["repo", "view", "--json", "owner,name", "--jq", "{owner: .owner.login, repo: .name}"])) return readOk(JSON.stringify({ owner: "acme", repo: "repo" }));
      if (same(args, ["api", "graphql", "-f", `query=${QUERY}`, "-f", "owner=acme", "-f", "repo=repo", "-F", `number=${PR}`])) return readOk(JSON.stringify({ data: { repository: { pullRequest: { reviewThreads: { nodes: [{ id: "PRRT_1", isResolved: this.#state.threadResolved, isOutdated: false, comments: { nodes: [{ author: { login: SELF }, body: this.#threadBody }], pageInfo: { hasNextPage: false } } }], pageInfo: { hasNextPage: false } } } } } }));
      throw new Error("closed runner rejected read " + LEAKS.join(" "));
    }
    async #write(args: string[], stdin: string): Promise<GhResult> {
      this.#record("write", args, stdin);
      const summary = ["api", "--method", "POST", `repos/{owner}/{repo}/pulls/${PR}/comments`, "--input", "-"];
      const review = ["api", "--method", "POST", `repos/{owner}/{repo}/pulls/${PR}/reviews`, "--input", "-"];
      const resolve = ["api", "graphql", "-f", `query=${RESOLVE}`, "-f", "threadId=PRRT_1"];
      const parent = this.#state.comments.find(item => item.in_reply_to_id === null && item.body.includes("lgtm:summary:v2:"));
      const reply = ["api", "--method", "POST", `repos/{owner}/{repo}/pulls/${PR}/comments/${parent?.id}/replies`, "--input", "-"];
      if (same(args, summary)) {
        if (this.#fail("summary")) return writeBad();
        const payload = JSON.parse(stdin) as { body: string; commit_id: string; path: string; subject_type: string };
        assert.deepEqual(Object.keys(payload).sort(), ["body", "commit_id", "path", "subject_type"]);
        const id = this.#state.nextComment;
        const comment: Comment = Object.freeze({ id, body: payload.body, html_url: `https://github.com/acme/repo/pull/${PR}#discussion_r${id}`, author_login: SELF, commit_id: HEAD, path: payload.path, line: null, side: null, subject_type: "file", in_reply_to_id: null });
        this.#replace({ comments: Object.freeze([...this.#state.comments, comment]), nextComment: id + 1 });
        return writeOk();
      }
      if (same(args, review)) {
        if (this.#fail("review")) return writeBad();
        const payload = JSON.parse(stdin) as { body: string };
        const id = this.#state.nextReview;
        const stored: Review = Object.freeze({ id, body: payload.body, html_url: `https://github.com/acme/repo/pull/${PR}#pullrequestreview-${id}`, author_login: SELF, commit_id: HEAD, state: "COMMENTED" });
        this.#replace({ reviews: Object.freeze([...this.#state.reviews, stored]), nextReview: id + 1 });
        return writeOk();
      }
      if (parent !== undefined && same(args, reply)) {
        const payload = JSON.parse(stdin) as { body: string };
        assert.deepEqual(Object.keys(payload), ["body"]);
        const id = this.#state.nextComment;
        const comment: Comment = Object.freeze({ id, body: payload.body, html_url: `https://github.com/acme/repo/pull/${PR}#discussion_r${id}`, author_login: SELF, commit_id: HEAD, path: "src/review.ts", line: null, side: null, subject_type: "file", in_reply_to_id: parent.id });
        this.#replace({ comments: Object.freeze([...this.#state.comments, comment]), nextComment: id + 1 });
        return writeOk();
      }
      if (same(args, resolve)) {
        assert.equal(stdin, "");
        if (this.#fail("threads")) return writeBad();
        this.#replace({ threadResolved: true });
        return writeOk(JSON.stringify({ data: { resolveReviewThread: { thread: { id: "PRRT_1", isResolved: true } } } }));
      }
      throw new Error("closed runner rejected write " + LEAKS.join(" "));
    }
  }

  const writes = (runner: ClosedPublicationRunner) => runner.state.transcript.filter(event => event.kind === "write");
  const bodies = (runner: ClosedPublicationRunner) => [...runner.state.comments.map(item => item.body), ...runner.state.reviews.map(item => item.body)].join("\n");
  function assertNoLeaks(text: string): void { for (const forbidden of LEAKS) assert.ok(!text.includes(forbidden)); }
  function task7OutputContractFixture(result: PublicationResult): string {
    const human = result.locale === "pt-BR" ? "Revisão concluída" : result.locale === "es-AR" ? "Revisión completada" : "Review completed";
    const machine = { status: result.status, locale: result.locale, score: result.score, verdict: result.verdict, runFingerprint: result.runFingerprint, summaryUrl: result.summaryUrl, reviewUrl: result.reviewUrl, inline: result.inline, unanchored: result.unanchored, unverified: result.unverified, severity: result.severity, resolvedThreads: result.resolvedThreads, unansweredQuestions: result.unansweredQuestions, commentsNotPublished: result.commentsNotPublished, errors: result.errors };
    return human + ": " + result.verdict + " (" + result.status + ")\n" + JSON.stringify(machine);
  }
  async function publishInitialAndTwoResumes(plan: PublicationPlan, runner: ClosedPublicationRunner) {
    const first = await publishPlan(plan, HEAD, runner);
    const second = await publishPlan(plan, HEAD, runner);
    const writesAfterSecond = writes(runner).length;
    const third = await publishPlan(plan, HEAD, runner);
    assert.equal(writes(runner).length, writesAfterSecond, "second resume must add no write");
    return { first, second, third } as const;
  }
  const codes = (result: PublicationResult) => result.errors.map(error => error.code);
  const writeKinds = (runner: ClosedPublicationRunner) => writes(runner).map(event => {
    if (event.args[2] === "POST" && event.args[3]?.endsWith("/comments")) return "summary";
    if (event.args[2] === "POST" && event.args[3]?.endsWith("/reviews")) return "review";
    if (event.args[1] === "graphql") return "resolve";
    return "reply";
  });

  test("interactive matrix covers all locales and the omitted locale defaults to pt-BR", async () => {
    assert.equal(compose([String(PR)]).invocation.locale, "pt-BR");
    for (const locale of LOCALES) {
      const flow = compose([String(PR), `--locale=${locale}`]);
      const runner = new ClosedPublicationRunner(flow.stale);
      assert.equal(flow.invocation.auto, false);
      assert.equal(runner.state.transcript.length, 0);
      for (const exact of [flow.plan.summaryMarkdown, flow.plan.reviewBodyMarkdown, ...flow.plan.comments.map(item => item.markdown), ...flow.plan.unanchored.map(item => item.markdown)]) assert.ok(flow.preview.includes(exact));
      const confirmedByTest = true;
      assert.equal(runner.state.transcript.length, 0, "no mutation before explicit confirmation");
      assert.equal(confirmedByTest, true);
      const run = await publishInitialAndTwoResumes(flow.plan, runner);
      assert.deepEqual([run.first.status, run.second.status, run.third.status], ["completed", "completed", "completed"]);
      assert.deepEqual(writeKinds(runner), ["summary", "review", "resolve"]);
      assert.deepEqual([run.first.inline, run.first.unanchored, run.first.unverified, run.first.resolvedThreads], [4, 1, 0, 1]);
    }
  });

  test("preview and payloads preserve exact plan bytes, badges, and the unanchored disclosure", async () => {
    const flow = compose([String(PR)]);
    const unanchoredFinding = flow.parsed.flatMap(result => result.findings).find(finding => finding.line === 99)!;
    const exactMarker = marker("pt-BR", fingerprint("pt-BR", unanchoredFinding));
    const exactUnanchored = badge("performance", "low") + "\n\npt\\-BR unanchored full message\n\n" + exactMarker;
    assert.equal(flow.plan.unanchored[0]!.markdown, exactUnanchored);
    for (const exact of [exactUnanchored, "`src/review.ts:99`", "performance", "low", "diff_anchor_unavailable"]) assert.ok(flow.plan.summaryMarkdown.includes(exact));
    assert.deepEqual(flow.plan.comments.map(item => item.line), [2, 3, 4, 5]);
    assert.ok(flow.plan.comments.every(item => item.line !== 99));
    for (const item of flow.plan.comments) assert.ok(item.markdown.startsWith(badge(item.criterion, item.severity)));
    const runner = new ClosedPublicationRunner(flow.stale);
    assert.equal(runner.state.transcript.length, 0);
    const run = await publishInitialAndTwoResumes(flow.plan, runner);
    assert.deepEqual({ status: run.first.status, summaryUrl: run.first.summaryUrl, reviewUrl: run.first.reviewUrl, inline: run.first.inline, unanchored: run.first.unanchored, severity: run.first.severity, unresolved: run.first.unverified, unanswered: run.first.unansweredQuestions, notPublished: run.first.commentsNotPublished, resolved: run.first.resolvedThreads, codes: codes(run.first) }, { status: "completed", summaryUrl: SUMMARY_URL, reviewUrl: REVIEW_URL, inline: 4, unanchored: 1, severity: { critical: 1, high: 1, medium: 1, low: 2 }, unresolved: 0, unanswered: 0, notPublished: 0, resolved: 1, codes: [] });
    const summaryWrite = writes(runner).find(event => event.args[3]?.endsWith("/comments"))!;
    const reviewWrite = writes(runner).find(event => event.args[3]?.endsWith("/reviews"))!;
    const summaryPayload = JSON.parse(summaryWrite.stdin) as { body: string; commit_id: string; path: string; subject_type: string };
    const reviewPayload = JSON.parse(reviewWrite.stdin) as { body: string; comments: unknown[]; commit_id: string; event: string };
    assert.equal(summaryPayload.body.slice(0, flow.plan.summaryMarkdown.length), flow.plan.summaryMarkdown);
    assert.match(summaryPayload.body.slice(flow.plan.summaryMarkdown.length), /^\n\n<!-- lgtm:summary:v2:[a-f0-9]{64} -->$/);
    const linked = flow.plan.reviewBodyMarkdown.replace("{{MAIN_SUMMARY_URL}}", SUMMARY_URL);
    assert.equal(reviewPayload.body.slice(0, linked.length), linked);
    assert.match(reviewPayload.body.slice(linked.length), /^\n\n<!-- lgtm:review:v2:[a-f0-9]{64} -->$/);
    assert.deepEqual(reviewPayload.comments, flow.plan.comments.map(item => ({ path: item.path, line: item.line, side: item.side, body: item.markdown })));
    assert.deepEqual([summaryPayload.commit_id, summaryPayload.path, summaryPayload.subject_type, reviewPayload.commit_id, reviewPayload.event], [HEAD, "src/review.ts", "file", HEAD, flow.plan.verdict]);
  });

  test("automatic matrix retains unanswered questions, comments, and safe Task 7 output", async () => {
    for (const locale of LOCALES) {
      const flow = compose([String(PR), "--auto", `--locale=${locale}`]);
      const runner = new ClosedPublicationRunner(flow.stale);
      const run = await publishInitialAndTwoResumes(flow.plan, runner);
      assert.deepEqual([flow.invocation.auto, run.first.locale, run.first.verdict, run.first.unverified, run.first.unansweredQuestions], [true, locale, "COMMENT", 1, 1]);
      const output = task7OutputContractFixture(run.first);
      const lines = output.split("\n").filter(line => line.length > 0);
      const machine = JSON.parse(lines.at(-1)!) as Record<string, unknown>;
      const human = locale === "pt-BR" ? "Revisão concluída" : locale === "es-AR" ? "Revisión completada" : "Review completed";
      assert.ok(lines[0]!.startsWith(human));
      assert.deepEqual([machine.status, machine.locale, machine.score, machine.verdict, machine.summaryUrl, machine.reviewUrl, machine.inline, machine.unanchored, machine.unverified, machine.unansweredQuestions, machine.commentsNotPublished], ["completed", locale, flow.plan.total, "COMMENT", SUMMARY_URL, REVIEW_URL, 4, 1, 1, 1, 0]);
      assert.ok(!bodies(runner).includes("clarification") && !bodies(runner).includes("confirmation"));
      assertNoLeaks(bodies(runner) + JSON.stringify(run.first) + output);
    }
    const flow = compose([String(PR), "--auto", "--locale=en-US"]);
    const contradictory = { ...flow.aggregate, verdict: "APPROVE" as const, unverified: 1 };
    const runner = new ClosedPublicationRunner(flow.stale);
    assert.throws(() => createPublicationPlan(flow.invocation, contradictory, NORMAL, flow.plan.unansweredQuestions), /approve unverified/i);
    assert.equal(runner.state.transcript.length, 0);
  });

  test("binary-only and summary-create fallbacks keep a review and exact safe state", async () => {
    const binary = compose([String(PR), "--locale=en-US"], BINARY);
    const binaryRunner = new ClosedPublicationRunner(binary.stale);
    const binaryRun = await publishInitialAndTwoResumes(binary.plan, binaryRunner);
    assert.deepEqual(writeKinds(binaryRunner), ["review", "resolve"]);
    assert.deepEqual([binaryRun.first.status, binaryRun.first.summaryUrl, binaryRun.first.reviewUrl, binaryRun.first.inline, binaryRun.first.unanchored, binaryRun.first.resolvedThreads, codes(binaryRun.first)], ["completed", null, REVIEW_URL, 0, 5, 1, []]);
    assert.equal(writes(binaryRunner).some(event => event.args[3]?.endsWith("/comments")), false);

    const failed = compose([String(PR), "--locale=es-AR"]);
    const failedRunner = new ClosedPublicationRunner(failed.stale, ["summary"]);
    const failedRun = await publishInitialAndTwoResumes(failed.plan, failedRunner);
    assert.deepEqual(writeKinds(failedRunner), ["summary", "review", "resolve"]);
    assert.deepEqual([failedRun.first.status, failedRun.first.summaryUrl, failedRun.first.reviewUrl, failedRun.first.inline, failedRun.first.unanchored, failedRun.first.resolvedThreads, codes(failedRun.first)], ["completed", null, REVIEW_URL, 4, 1, 1, ["summary_create_failed"]]);
    const fallbackPayload = JSON.parse(writes(failedRunner).find(event => event.args[3]?.endsWith("/reviews"))!.stdin) as { body: string; comments: unknown[] };
    assert.ok(fallbackPayload.body.includes(failed.plan.summaryMarkdown));
    assert.deepEqual(fallbackPayload.comments, failed.plan.comments.map(item => ({ path: item.path, line: item.line, side: item.side, body: item.markdown })));
    assertNoLeaks(bodies(failedRunner) + JSON.stringify(failedRun.first));
  });

  test("review failure is partial, replies safely once, then resumes twice without duplicates", async () => {
    const flow = compose([String(PR), "--locale=pt-BR"]);
    const runner = new ClosedPublicationRunner(flow.stale, ["review"]);
    const run = await publishInitialAndTwoResumes(flow.plan, runner);
    assert.deepEqual([run.first.status, run.first.summaryUrl, run.first.reviewUrl, run.first.inline, run.first.commentsNotPublished, run.first.resolvedThreads, codes(run.first)], ["partial", SUMMARY_URL, null, 0, 4, 0, ["review_publish_failed"]]);
    assert.deepEqual([run.second.status, run.third.status, run.second.summaryUrl, run.second.reviewUrl, run.second.resolvedThreads, codes(run.second)], ["partial", "partial", SUMMARY_URL, REVIEW_URL, 1, ["review_publish_failed"]]);
    assert.deepEqual(writeKinds(runner), ["summary", "review", "reply", "review", "resolve"]);
    assert.equal(runner.state.comments.filter(item => item.in_reply_to_id !== null).length, 1);
    assert.equal(runner.state.reviews.length, 1);
    assertNoLeaks(bodies(runner) + JSON.stringify(run));
  });

  test("thread failure is partial and a thrown pre-mutation read fails closed", async () => {
    const flow = compose([String(PR), "--locale=en-US"]);
    const runner = new ClosedPublicationRunner(flow.stale, ["threads"]);
    const run = await publishInitialAndTwoResumes(flow.plan, runner);
    assert.deepEqual([run.first.status, run.first.summaryUrl, run.first.reviewUrl, run.first.inline, run.first.commentsNotPublished, run.first.resolvedThreads, codes(run.first)], ["partial", SUMMARY_URL, REVIEW_URL, 4, 0, 0, ["thread_resolution_failed"]]);
    assert.deepEqual([run.second.status, run.third.status, run.second.resolvedThreads, codes(run.second)], ["partial", "partial", 1, ["thread_resolution_failed"]]);
    assert.deepEqual(writeKinds(runner), ["summary", "review", "resolve", "reply", "resolve"]);
    assert.equal(runner.state.comments.filter(item => item.in_reply_to_id !== null).length, 1);
    assertNoLeaks(bodies(runner) + JSON.stringify(run));

    const closed = new ClosedPublicationRunner(flow.stale, ["snapshot-throw"]);
    const result = await publishPlan(flow.plan, HEAD, closed);
    assert.deepEqual([result.status, result.summaryUrl, result.reviewUrl, result.inline, result.commentsNotPublished, result.resolvedThreads, codes(result)], ["failed", null, null, 0, 4, 0, ["summary_create_failed"]]);
    assert.equal(writes(closed).length, 0);
    const report = task7OutputContractFixture(result);
    assertNoLeaks(bodies(closed) + JSON.stringify(result) + report);
  });

  test("same-locale markers dedupe while a second locale has a distinct v2 identity", async () => {
    const portuguese = compose([String(PR), "--locale=pt-BR"]);
    const runner = new ClosedPublicationRunner(portuguese.stale);
    await publishInitialAndTwoResumes(portuguese.plan, runner);
    const before = writes(runner).length;
    const english = compose([String(PR), "--locale=en-US"]);
    const englishRun = await publishInitialAndTwoResumes(english.plan, runner);
    assert.equal(englishRun.first.status, "completed");
    assert.equal(runner.state.reviews.length, 2);
    assert.equal(runner.state.comments.filter(item => item.body.includes("lgtm:summary:v2:")).length, 2);
    assert.equal(writes(runner).length, before + 2);
    assert.notDeepEqual(portuguese.plan.findingMarkers, english.plan.findingMarkers);
    const reviewPayloads = writes(runner).filter(event => event.args[3]?.endsWith("/reviews")).map(event => JSON.parse(event.stdin) as { comments: readonly { body: string }[] });
    assert.equal(reviewPayloads.length, 2);
    assert.ok(reviewPayloads[0]!.comments.some(comment => comment.body.includes(portuguese.plan.findingMarkers[0]!)));
    assert.ok(reviewPayloads[1]!.comments.some(comment => comment.body.includes(english.plan.findingMarkers[0]!)));
  });

  test("CWE-79 rejects active markup at planning while valid text and code spans survive", () => {
    for (const unsafe of ["<b>raw html</b>", "![image](https://evil.invalid/a.png)", "@octocat please inspect"]) {
      const invocation = parseInvocation([String(PR), "--locale=en-US"]);
      const parsed = raw("en-US", unsafe).map(value => parseAgentResult(value));
      assert.equal(parsed[1]!.findings[0]!.message, unsafe, "schema validation accepts the value at this boundary");
      const aggregate = buildAggregate({ results: parsed, existingComments: [staleBody("en-US")], unverifiedCount: 0, locale: "en-US" });
      assert.throws(() => createPublicationPlan(invocation, aggregate, NORMAL, []), /unsafe|markup|mention|message/i);
    }
    const safe = compose([String(PR), "--locale=en-US"], NORMAL, "Use `allowlist` and validated plain text.");
    assert.ok(renderPreview(safe.plan).includes("Use `allowlist` and validated plain text."));
  });
  ```

- [ ] Run `node --test plugins/lgtm/tests/review-flow.test.ts`. Expect `0`,
  `# tests 8`, `# pass 8`, `# fail 0`, `# cancelled 0`, and
  `# skipped 0`; `TASK_8_REPLACE_SENTINEL` must be absent.

- [ ] Run `npm test`. Expect exit `0`, `# fail 0`, and at least `95%` line and
  function coverage. Do not run `npm test -- plugins/lgtm/tests/review-flow.test.ts`.

- [ ] Run `npm run validate`. Expect `0` and exact success line
  `All manifests valid.`.

- [ ] Commit only Task 8:

  ```text
  git add plugins/lgtm/tests/review-flow.test.ts
  git commit -m "test(lgtm): cover automated review flow"
  ```

  `git add` is silent. Commit exits `0` with that subject and only
  `plugins/lgtm/tests/review-flow.test.ts`; never call it Task 7.
