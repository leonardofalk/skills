---
task: 4
slug: github-publication-state
requires: [3]
status: pending
model: opus
effort: high
skills:
  - meli-security-expert:meli-security-expert
files:
  - plugins/lgtm/scripts/lib/publication-state.ts
  - plugins/lgtm/scripts/lib/gh.ts
  - plugins/lgtm/tests/publication-state.test.ts
---

# Task Four — GitHub Publication State

Read `000-overview.md` first.

## Goal

Define a validated run identity, reconcile only trustworthy GitHub artifacts,
and select the earliest absent mutation so Task 005 never retries a write
blindly.

## Interfaces

Task 003 supplies:

```ts
import type { Locale } from "./locales.ts";
import {
  hashPublicationPlan,
  type PublicationPlan,
  type SummaryDestination,
} from "./publication-plan.ts";
```

Consume the existing `pr`, `locale`, summary routing, verdict, and 64-hex
`hashPublicationPlan(plan)` without replanning. Preserve all `gh.ts` exports
and behavior: `GhResult`, object `GhRunner`, `GH_NOT_FOUND`, `SpawnGhRunner`,
`GhVersion`, `parseGhVersion`, `compareVersions`, `GhAuthStatus`, and
`parseGhAuthStatus`. Step 3 adds readonly records and this reader:

```ts
export function readGitHubPublicationSnapshot(
  pr: number, runner: GhRunner,
): GitHubPublicationSnapshot;
```

Task 005 consumes Step 4's `RunIdentityInput`, `PublicationExpectation`,
`PublicationState`, immutable artifacts, four-code
`StablePublicationErrorCode`, and these functions:

```ts
export function createRunFingerprint(input: RunIdentityInput): string;
export function createPublicationExpectation(plan: PublicationPlan, headSha: string): PublicationExpectation;
export function summaryMarker(runFingerprint: string): string;
export function reviewMarker(runFingerprint: string): string;
export function errorMarker(runFingerprint: string, code: StablePublicationErrorCode): string;
export function reconcilePublicationState(expectation: PublicationExpectation, snapshot: GitHubPublicationSnapshot): PublicationState;
export function decidePublicationResume(expectation: PublicationExpectation, state: PublicationState, eligibleThreadCount: number, summaryUnavailable?: boolean): Readonly<{ next: ResumeMutation }>;
export function shouldPostError(state: PublicationState, code: StablePublicationErrorCode): boolean;
```

Allow only safe positive PR, 40-hex head, known locale, and 64-hex plan hash.
Use closed `gh api` projections and fixed arguments. Reconciliation requires
self author, current PR/head, exact kind/state/marker/reply parent; reject a
review lacking its summary. Freeze outputs and expose only generic errors.
Task 001 already ran `npm ci` from the committed lockfile and verified
`yaml@2.9.0`; do not reinstall or change dependency manifests.

## Steps

- [ ] **Step 1: Write the complete failing native Node test in `plugins/lgtm/tests/publication-state.test.ts`.**

  ```ts
  import assert from "node:assert/strict";
  import { createHash } from "node:crypto";
  import test from "node:test";

  import {
    GitHubBoundaryError,
    readGitHubPublicationSnapshot,
    type GhResult,
    type GhRunner,
    type GitHubPublicationSnapshot,
    type GitHubReviewCommentRecord,
    type GitHubReviewRecord,
  } from "../scripts/lib/gh.ts";
  import type { PublicationPlan } from "../scripts/lib/publication-plan.ts";
  import {
    PublicationStateError,
    createPublicationExpectation,
    createRunFingerprint,
    decidePublicationResume,
    errorMarker,
    reconcilePublicationState,
    reviewMarker,
    shouldPostError,
    summaryMarker,
    type PublicationExpectation,
  } from "../scripts/lib/publication-state.ts";

  const HEAD = "0123456789abcdef0123456789abcdef01234567";
  const OTHER_HEAD = "fedcba9876543210fedcba9876543210fedcba98";
  const SELF = "lgtm-reviewer";

  const plan = (overrides: Partial<PublicationPlan> = {}): PublicationPlan => ({
    pr: 42, auto: true, locale: "pt-BR", total: 100, verdict: "APPROVE",
    unverified: 0, summaryDestination: "file-comment",
    summaryFilePath: "src/a.ts",
    mutationOrder: ["create-file-summary", "publish-atomic-review", "resolve-threads"],
    summaryMarkdown: "summary", reviewBodyMarkdown: "review", comments: [],
    unanchored: [], findingMarkers: [], toResolve: [], unansweredQuestions: [],
    runFingerprintInput: "fixture-plan-v1", ...overrides,
  });

  const expectation = (
    overrides: Partial<PublicationPlan> = {},
  ): PublicationExpectation => createPublicationExpectation(plan(overrides), HEAD);

  const comment = (
    e: PublicationExpectation,
    overrides: Partial<GitHubReviewCommentRecord> = {},
  ): GitHubReviewCommentRecord => ({
    id: 7, body: summaryMarker(e.runFingerprint),
    htmlUrl: "https://github.com/acme/repo/pull/42#discussion_r7",
    authorLogin: SELF, commitId: HEAD, path: "src/a.ts", line: null,
    side: null, subjectType: "file", inReplyToId: null, ...overrides,
  });

  const review = (
    e: PublicationExpectation,
    overrides: Partial<GitHubReviewRecord> = {},
  ): GitHubReviewRecord => ({
    id: 9, body: reviewMarker(e.runFingerprint),
    htmlUrl: "https://github.com/acme/repo/pull/42#pullrequestreview-9",
    authorLogin: SELF, commitId: HEAD, state: "APPROVED", ...overrides,
  });

  const snapshot = (
    comments: readonly GitHubReviewCommentRecord[],
    reviews: readonly GitHubReviewRecord[],
  ): GitHubPublicationSnapshot => ({ pr: 42, viewerLogin: SELF, comments, reviews });

  const githubFixture = (
    commentUrl = "https://github.com/acme/repo/pull/42#discussion_r7",
    reviewUrl = "https://github.com/acme/repo/pull/42#pullrequestreview-9",
    calls: string[][] = [],
  ): GhRunner => ({ run(args: string[]): GhResult {
    calls.push([...args]);
    if (args[1] === "user") return { code: 0, stdout: JSON.stringify({ login: SELF }), stderr: "" };
    if (args[3]?.endsWith("/comments")) return { code: 0, stdout: JSON.stringify([{
      id: 7, body: "", html_url: commentUrl, author_login: SELF, commit_id: HEAD,
      path: "src/a.ts", line: null, side: null, subject_type: "file", in_reply_to_id: null,
    }]), stderr: "" };
    return { code: 0, stdout: JSON.stringify([{
      id: 9, body: "", html_url: reviewUrl, author_login: SELF,
      commit_id: HEAD, state: "APPROVED",
    }]), stderr: "" };
  } });

  test("derives deterministic plan-bound identity and fixed v2 markers", () => {
    const p = plan();
    const e = createPublicationExpectation(p, HEAD);
    const expected = createHash("sha256").update(JSON.stringify({
      pr: 42, headSha: HEAD, locale: "pt-BR",
      planHash: createHash("sha256").update(p.runFingerprintInput).digest("hex"),
    })).digest("hex");
    assert.equal(e.runFingerprint, expected);
    assert.equal(summaryMarker(expected), `<!-- lgtm:summary:v2:${expected} -->`);
    assert.equal(reviewMarker(expected), `<!-- lgtm:review:v2:${expected} -->`);
    assert.equal(errorMarker(expected, "thread_resolution_failed"),
      `<!-- lgtm:error:v2:${expected}:thread_resolution_failed -->`);
    assert.notEqual(createRunFingerprint({ ...e, headSha: OTHER_HEAD }), expected);
    assert.throws(() => createPublicationExpectation(p, `${HEAD}00`), PublicationStateError);
  });

  test("reads exact projected schemas through unchanged object GhRunner arguments", () => {
    const calls: string[][] = [];
    const value = readGitHubPublicationSnapshot(42, githubFixture(undefined, undefined, calls));
    assert.deepEqual([value.viewerLogin, value.comments.length, value.reviews.length], [SELF, 1, 1]);
    assert.ok(Object.isFrozen(value) && Object.isFrozen(value.comments));
    assert.deepEqual(calls, [
      ["api", "user", "--jq", "{login: .login}"],
      ["api", "--paginate", "--slurp", "repos/{owner}/{repo}/pulls/42/comments", "--jq",
        "map(.[]) | map({id,body,html_url,author_login:.user.login,commit_id,path,line,side,subject_type,in_reply_to_id})"],
      ["api", "--paginate", "--slurp", "repos/{owner}/{repo}/pulls/42/reviews", "--jq",
        "map(.[]) | map({id,body,html_url,author_login:.user.login,commit_id,state})"],
    ]);
  });

  test("rejects every noncanonical raw GitHub artifact URL at the public boundary", () => {
    const host = "https://github.com", discussion = `${host}/acme/repo/pull/42#discussion_r7`;
    const reviewUrl = `${host}/acme/repo/pull/42#pullrequestreview-9`;
    const cases = [
      `${host}:443/acme/repo/pull/42#discussion_r7`,
      "https://user@github.com/acme/repo/pull/42#discussion_r7",
      `${host}/acme/repo/pull/42?x=1#discussion_r7`,
      "https://gitlab.com/acme/repo/pull/42#discussion_r7",
      `${host}/acme/repo/pull/41#discussion_r7`,
      `${host}/acme//repo/pull/42#discussion_r7`,
      `${host}/acme/repo/pull/42/extra#discussion_r7`,
      `${host}/acme/repo/pull/042#discussion_r7`,
      `${host}/acme/repo/pull/4.2e1#discussion_r7`,
      `${host}/acme%2Frepo/repo/pull/42#discussion_r7`,
      `${host}/%61cme/repo/pull/42#discussion_r7`,
      `${host}/acme/repo/pull/42#discussion_r8`,
      `${host}/acme/repo/pull/42#pullrequestreview-7`,
    ];
    for (const url of cases) {
      assert.throws(() => readGitHubPublicationSnapshot(42, githubFixture(url, reviewUrl)),
        (error: unknown) => error instanceof GitHubBoundaryError &&
          error.code === "github_response_invalid", url);
    }
    assert.throws(() => readGitHubPublicationSnapshot(42,
      githubFixture(discussion, `${host}/acme/repo/pull/42#discussion_r9`)), GitHubBoundaryError);
  });

  test("rejects malformed responses and hides runner details", () => {
    const malformed: GhRunner = { run(args) {
      if (args[1] === "user") return { code: 0, stdout: '{"login":"lgtm-reviewer","extra":true}', stderr: "" };
      return { code: 0, stdout: "[]", stderr: "" };
    } };
    assert.throws(() => readGitHubPublicationSnapshot(42, malformed),
      (error: unknown) => error instanceof GitHubBoundaryError && error.code === "github_response_invalid");
    const leaking: GhRunner = { run() { throw new Error("token ghp_secret from stderr"); } };
    assert.throws(() => readGitHubPublicationSnapshot(42, leaking),
      (error: unknown) => error instanceof GitHubBoundaryError &&
        error.code === "github_read_failed" && error.message === "github_read_failed");
    assert.throws(() => readGitHubPublicationSnapshot(0, leaking),
      (error: unknown) => error instanceof GitHubBoundaryError && error.code === "github_arguments_invalid");
  });

  test("reuses only self-authored current-head artifacts of the intended kind and state", () => {
    const e = expectation();
    const validSummary = comment(e);
    const validReview = review(e);
    const validError = comment(e, {
      id: 10, body: errorMarker(e.runFingerprint, "thread_resolution_failed"),
      htmlUrl: "https://github.com/acme/repo/pull/42#discussion_r10", inReplyToId: 7,
    });
    const comments = [
      comment(e, { id: 1, authorLogin: "attacker", htmlUrl: "https://github.com/acme/repo/pull/42#discussion_r1" }),
      comment(e, { id: 2, commitId: OTHER_HEAD, htmlUrl: "https://github.com/acme/repo/pull/42#discussion_r2" }),
      comment(e, { id: 3, subjectType: "line", line: 2, side: "RIGHT", htmlUrl: "https://github.com/acme/repo/pull/42#discussion_r3" }),
      validSummary,
      comment(e, { id: 11, body: errorMarker(e.runFingerprint, "error_reply_failed"),
        htmlUrl: "https://github.com/acme/repo/pull/42#discussion_r11", inReplyToId: 999 }),
      validError,
    ];
    const reviews = [
      review(e, { id: 4, state: "COMMENTED", htmlUrl: "https://github.com/acme/repo/pull/42#pullrequestreview-4" }),
      validReview,
    ];
    const state = reconcilePublicationState(e, snapshot(comments, reviews));
    assert.deepEqual(state.summary, { id: 7, url: validSummary.htmlUrl,
      source: "file-comment", replyTargetId: 7 });
    assert.deepEqual(state.review, { id: 9, url: validReview.htmlUrl, state: "APPROVED" });
    assert.deepEqual(state.reportedErrors, ["thread_resolution_failed"]);
    assert.equal(shouldPostError(state, "thread_resolution_failed"), false);
    assert.equal(shouldPostError(state, "error_reply_failed"), true);
    assert.deepEqual(decidePublicationResume(e, state, 2), { next: "resolve-threads" });
    assert.ok(Object.isFrozen(state) && Object.isFrozen(state.summary) && Object.isFrozen(state.reportedErrors));
  });

  test("ignores forged, stale, wrong-run, and wrong-kind markers", () => {
    const e = expectation();
    const other = "a".repeat(64);
    const state = reconcilePublicationState(e, snapshot([
      comment(e, { authorLogin: "attacker" }),
      comment(e, { body: summaryMarker(other) }),
      comment(e, { commitId: OTHER_HEAD }),
      comment(e, { subjectType: "line", line: 2, side: "RIGHT" }),
    ], [review(e, { state: "COMMENTED" })]));
    assert.deepEqual(state, { summary: null, review: null, reportedErrors: [] });
    assert.deepEqual(decidePublicationResume(e, state, 0), { next: "create-summary" });
  });

  test("recognizes review-body fallback and resumes only the earliest absent artifact", () => {
    const e = expectation();
    const fallbackReview = review(e, {
      body: `${summaryMarker(e.runFingerprint)}\n${reviewMarker(e.runFingerprint)}`,
    });
    const fallback = reconcilePublicationState(e, snapshot([], [fallbackReview]));
    assert.deepEqual(fallback.summary, { id: 9, url: fallbackReview.htmlUrl,
      source: "review-body", replyTargetId: null });
    assert.deepEqual(decidePublicationResume(e, fallback, 0), { next: "complete" });
    assert.equal(shouldPostError(fallback, "thread_resolution_failed"), false);

    const empty = reconcilePublicationState(e, snapshot([], []));
    assert.deepEqual(decidePublicationResume(e, empty, 0, true), { next: "publish-review" });
    const bodyExpectation = expectation({
      summaryDestination: "review-body", summaryFilePath: null,
      mutationOrder: ["publish-atomic-review", "resolve-threads"],
    });
    const bodyEmpty = reconcilePublicationState(bodyExpectation, snapshot([], []));
    assert.deepEqual(decidePublicationResume(bodyExpectation, bodyEmpty, 0), { next: "publish-review" });
    assert.throws(() => reconcilePublicationState(e, snapshot([], [review(e)])), PublicationStateError);
    assert.throws(() => reconcilePublicationState(e, { ...snapshot([], []), pr: 41 }), PublicationStateError);
  });
  ```

- [ ] **Step 2: Run the focused test and observe RED.**

  ```sh
  node --test plugins/lgtm/tests/publication-state.test.ts
  ```

  Expect exit `1`, `# fail 1`, and missing `publication-state.ts`; never run live `gh`.

- [ ] **Step 3: Extend `plugins/lgtm/scripts/lib/gh.ts` without changing its existing exports or behavior.** Keep the current 80 lines exactly, then append this complete code:

  ```ts
  export const GITHUB_BOUNDARY_ERROR_CODES = [
    "github_arguments_invalid", "github_read_failed",
    "github_response_invalid", "github_response_too_large",
  ] as const;
  export type GitHubBoundaryErrorCode = (typeof GITHUB_BOUNDARY_ERROR_CODES)[number];

  export class GitHubBoundaryError extends Error {
    readonly code: GitHubBoundaryErrorCode;
    constructor(code: GitHubBoundaryErrorCode) {
      super(code); this.name = "GitHubBoundaryError"; this.code = code;
    }
  }

  export type GitHubReviewState =
    | "APPROVED" | "COMMENTED" | "CHANGES_REQUESTED" | "DISMISSED" | "PENDING";

  export interface GitHubReviewCommentRecord {
    readonly id: number; readonly body: string; readonly htmlUrl: string;
    readonly authorLogin: string | null; readonly commitId: string | null;
    readonly path: string | null; readonly line: number | null;
    readonly side: "LEFT" | "RIGHT" | null;
    readonly subjectType: "line" | "file" | null;
    readonly inReplyToId: number | null;
  }
  export interface GitHubReviewRecord {
    readonly id: number; readonly body: string; readonly htmlUrl: string;
    readonly authorLogin: string | null; readonly commitId: string | null;
    readonly state: GitHubReviewState;
  }
  export interface GitHubPublicationSnapshot {
    readonly pr: number; readonly viewerLogin: string;
    readonly comments: readonly GitHubReviewCommentRecord[];
    readonly reviews: readonly GitHubReviewRecord[];
  }

  const MAX_GITHUB_JSON_BYTES = 4 * 1024 * 1024;
  const MAX_GITHUB_ARTIFACT_URL_LENGTH = 256;
  const SHA40 = /^[0-9a-f]{40}$/;
  const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\[bot\])?$/;
  const GITHUB_ARTIFACT_URL = /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9._-]{1,100})\/pull\/([1-9][0-9]{0,15})#(discussion_r[1-9][0-9]{0,15}|pullrequestreview-[1-9][0-9]{0,15})$/;
  const REVIEW_STATES = new Set<GitHubReviewState>(
    ["APPROVED", "COMMENTED", "CHANGES_REQUESTED", "DISMISSED", "PENDING"],
  );
  const COMMENT_KEYS = ["author_login", "body", "commit_id", "html_url", "id",
    "in_reply_to_id", "line", "path", "side", "subject_type"] as const;
  const REVIEW_KEYS = ["author_login", "body", "commit_id", "html_url", "id", "state"] as const;
  const COMMENTS_JQ = "map(.[]) | map({id,body,html_url,author_login:.user.login,commit_id,path,line,side,subject_type,in_reply_to_id})";
  const REVIEWS_JQ = "map(.[]) | map({id,body,html_url,author_login:.user.login,commit_id,state})";

  function boundary(code: GitHubBoundaryErrorCode): never { throw new GitHubBoundaryError(code); }
  function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return boundary("github_response_invalid");
    }
    const result = value as Record<string, unknown>;
    if (Object.keys(result).sort().join("\0") !== [...keys].sort().join("\0")) {
      return boundary("github_response_invalid");
    }
    return result;
  }
  function positiveId(value: unknown): number {
    if (!Number.isSafeInteger(value) || (value as number) < 1) return boundary("github_response_invalid");
    return value as number;
  }
  function nullableId(value: unknown): number | null {
    return value === null ? null : positiveId(value);
  }
  function text(value: unknown): string {
    if (value === null) return "";
    if (typeof value !== "string" || value.length > 1_000_000) return boundary("github_response_invalid");
    return value;
  }
  function nullableString(value: unknown, pattern?: RegExp): string | null {
    if (value === null) return null;
    if (typeof value !== "string" || value.length === 0 || value.length > 4096 ||
        value.includes("\0") || value.includes("\r") || value.includes("\n") ||
        (pattern !== undefined && !pattern.test(value))) return boundary("github_response_invalid");
    return value;
  }
  function login(value: unknown, nullable = true): string | null {
    if (value === null && nullable) return null;
    if (typeof value !== "string" || value.length > 100 || !LOGIN.test(value)) {
      return boundary("github_response_invalid");
    }
    return value;
  }
  function enumOrNull<T extends string>(value: unknown, allowed: readonly T[]): T | null {
    if (value === null) return null;
    if (typeof value !== "string" || !allowed.includes(value as T)) return boundary("github_response_invalid");
    return value as T;
  }
  function githubUrl(value: unknown, pr: number, anchor: string): string {
    if (typeof value !== "string" || value.length > MAX_GITHUB_ARTIFACT_URL_LENGTH) {
      return boundary("github_response_invalid");
    }
    const match = GITHUB_ARTIFACT_URL.exec(value);
    if (match === null || match[3] !== String(pr) || match[4] !== anchor) {
      return boundary("github_response_invalid");
    }
    return value;
  }
  function json(runner: GhRunner, args: string[]): unknown {
    let result: GhResult;
    try { result = runner.run([...args]); } catch { return boundary("github_read_failed"); }
    if (!Number.isInteger(result.code) || typeof result.stdout !== "string" ||
        typeof result.stderr !== "string") return boundary("github_response_invalid");
    if (result.code !== 0) return boundary("github_read_failed");
    if (Buffer.byteLength(result.stdout, "utf8") > MAX_GITHUB_JSON_BYTES) {
      return boundary("github_response_too_large");
    }
    try { return JSON.parse(result.stdout) as unknown; }
    catch { return boundary("github_response_invalid"); }
  }
  function commentRecord(value: unknown, pr: number): GitHubReviewCommentRecord {
    const v = record(value, COMMENT_KEYS), id = positiveId(v.id);
    const line = v.line === null ? null : positiveId(v.line);
    return Object.freeze({ id, body: text(v.body),
      htmlUrl: githubUrl(v.html_url, pr, `discussion_r${id}`),
      authorLogin: login(v.author_login), commitId: nullableString(v.commit_id, SHA40),
      path: nullableString(v.path), line,
      side: enumOrNull(v.side, ["LEFT", "RIGHT"] as const),
      subjectType: enumOrNull(v.subject_type, ["line", "file"] as const),
      inReplyToId: nullableId(v.in_reply_to_id) });
  }
  function reviewRecord(value: unknown, pr: number): GitHubReviewRecord {
    const v = record(value, REVIEW_KEYS), id = positiveId(v.id);
    if (typeof v.state !== "string" || !REVIEW_STATES.has(v.state as GitHubReviewState)) {
      return boundary("github_response_invalid");
    }
    return Object.freeze({ id, body: text(v.body),
      htmlUrl: githubUrl(v.html_url, pr, `pullrequestreview-${id}`),
      authorLogin: login(v.author_login), commitId: nullableString(v.commit_id, SHA40),
      state: v.state as GitHubReviewState });
  }

  export function readGitHubPublicationSnapshot(
    pr: number, runner: GhRunner,
  ): GitHubPublicationSnapshot {
    if (!Number.isSafeInteger(pr) || pr < 1) return boundary("github_arguments_invalid");
    const viewer = record(json(runner, ["api", "user", "--jq", "{login: .login}"]), ["login"]);
    const commentsRaw = json(runner, ["api", "--paginate", "--slurp",
      `repos/{owner}/{repo}/pulls/${pr}/comments`, "--jq", COMMENTS_JQ]);
    const reviewsRaw = json(runner, ["api", "--paginate", "--slurp",
      `repos/{owner}/{repo}/pulls/${pr}/reviews`, "--jq", REVIEWS_JQ]);
    if (!Array.isArray(commentsRaw) || !Array.isArray(reviewsRaw)) {
      return boundary("github_response_invalid");
    }
    return Object.freeze({ pr, viewerLogin: login(viewer.login, false) as string,
      comments: Object.freeze(commentsRaw.map((v) => commentRecord(v, pr))),
      reviews: Object.freeze(reviewsRaw.map((v) => reviewRecord(v, pr))) });
  }
  ```

  This preserves the existing no-shell `spawnSync` argument vector and consumers.

- [ ] **Step 4: Add the complete `plugins/lgtm/scripts/lib/publication-state.ts` implementation.**

  ```ts
  import { createHash } from "node:crypto";
  import type {
    GitHubPublicationSnapshot, GitHubReviewCommentRecord, GitHubReviewRecord,
  } from "./gh.ts";
  import { supportedLocales, type Locale } from "./locales.ts";
  import {
    hashPublicationPlan, type PublicationPlan, type SummaryDestination,
  } from "./publication-plan.ts";

  export interface RunIdentityInput {
    readonly pr: number; readonly headSha: string; readonly locale: Locale;
    readonly planHash: string;
  }
  export interface PublicationExpectation extends RunIdentityInput {
    readonly runFingerprint: string; readonly summaryDestination: SummaryDestination;
    readonly summaryFilePath: string | null;
    readonly expectedReviewState: "APPROVED" | "COMMENTED";
  }
  export const STABLE_PUBLICATION_ERROR_CODES = ["summary_create_failed",
    "review_publish_failed", "thread_resolution_failed", "error_reply_failed"] as const;
  export type StablePublicationErrorCode = (typeof STABLE_PUBLICATION_ERROR_CODES)[number];
  export interface PublicationSummaryArtifact {
    readonly id: number; readonly url: string;
    readonly source: "file-comment" | "review-body";
    readonly replyTargetId: number | null;
  }
  export interface PublicationReviewArtifact {
    readonly id: number; readonly url: string; readonly state: "APPROVED" | "COMMENTED";
  }
  export interface PublicationState {
    readonly summary: PublicationSummaryArtifact | null;
    readonly review: PublicationReviewArtifact | null;
    readonly reportedErrors: readonly StablePublicationErrorCode[];
  }
  export type ResumeMutation = "create-summary" | "publish-review" | "resolve-threads" | "complete";
  export class PublicationStateError extends Error {
    readonly code = "invalid_publication_state";
    constructor() { super("invalid_publication_state"); this.name = "PublicationStateError"; }
  }

  const SHA40 = /^[0-9a-f]{40}$/, SHA64 = /^[0-9a-f]{64}$/;
  function invalid(): never { throw new PublicationStateError(); }
  function freeze<T extends object>(value: T): Readonly<T> { return Object.freeze(value); }
  function assertRun(input: RunIdentityInput): void {
    if (!Number.isSafeInteger(input.pr) || input.pr < 1 || !SHA40.test(input.headSha) ||
        !supportedLocales.includes(input.locale) || !SHA64.test(input.planHash)) invalid();
  }
  export function createRunFingerprint(input: RunIdentityInput): string {
    assertRun(input);
    return createHash("sha256").update(JSON.stringify({ pr: input.pr,
      headSha: input.headSha, locale: input.locale, planHash: input.planHash })).digest("hex");
  }
  export function createPublicationExpectation(
    plan: PublicationPlan, headSha: string,
  ): PublicationExpectation {
    const planHash = hashPublicationPlan(plan);
    const identity = { pr: plan.pr, headSha, locale: plan.locale, planHash };
    const validDestination = plan.summaryDestination === "file-comment"
      ? typeof plan.summaryFilePath === "string" && plan.summaryFilePath.length > 0
      : plan.summaryDestination === "review-body" && plan.summaryFilePath === null;
    if (!validDestination || (plan.verdict !== "APPROVE" && plan.verdict !== "COMMENT")) invalid();
    return freeze({ ...identity, runFingerprint: createRunFingerprint(identity),
      summaryDestination: plan.summaryDestination, summaryFilePath: plan.summaryFilePath,
      expectedReviewState: plan.verdict === "APPROVE" ? "APPROVED" : "COMMENTED" });
  }
  function marker(kind: "summary" | "review", runFingerprint: string): string {
    if (!SHA64.test(runFingerprint)) invalid();
    return `<!-- lgtm:${kind}:v2:${runFingerprint} -->`;
  }
  export function summaryMarker(runFingerprint: string): string { return marker("summary", runFingerprint); }
  export function reviewMarker(runFingerprint: string): string { return marker("review", runFingerprint); }
  export function errorMarker(runFingerprint: string, code: StablePublicationErrorCode): string {
    if (!SHA64.test(runFingerprint) || !STABLE_PUBLICATION_ERROR_CODES.includes(code)) invalid();
    return `<!-- lgtm:error:v2:${runFingerprint}:${code} -->`;
  }
  function assertExpectation(e: PublicationExpectation): void {
    assertRun(e);
    if (createRunFingerprint(e) !== e.runFingerprint ||
        (e.expectedReviewState !== "APPROVED" && e.expectedReviewState !== "COMMENTED") ||
        (e.summaryDestination === "file-comment" ? !e.summaryFilePath
          : e.summaryDestination !== "review-body" || e.summaryFilePath !== null)) invalid();
  }
  function validSummaryComment(
    c: GitHubReviewCommentRecord, e: PublicationExpectation, self: string,
  ): boolean {
    return e.summaryDestination === "file-comment" && c.authorLogin === self &&
      c.commitId === e.headSha && c.inReplyToId === null && c.subjectType === "file" &&
      c.path === e.summaryFilePath && c.line === null && c.side === null &&
      c.body.includes(summaryMarker(e.runFingerprint));
  }
  function validReview(r: GitHubReviewRecord, e: PublicationExpectation, self: string): boolean {
    return r.authorLogin === self && r.commitId === e.headSha &&
      r.state === e.expectedReviewState && r.body.includes(reviewMarker(e.runFingerprint));
  }
  function validErrorReply(
    c: GitHubReviewCommentRecord, e: PublicationExpectation, self: string, rootId: number,
  ): boolean {
    return c.authorLogin === self && c.commitId === e.headSha && c.inReplyToId === rootId &&
      c.subjectType === "file" && c.path === e.summaryFilePath && c.line === null && c.side === null;
  }

  export function reconcilePublicationState(
    expectation: PublicationExpectation, snapshot: GitHubPublicationSnapshot,
  ): PublicationState {
    assertExpectation(expectation);
    if (snapshot.pr !== expectation.pr || typeof snapshot.viewerLogin !== "string" ||
        snapshot.viewerLogin.length === 0 || !Array.isArray(snapshot.comments) ||
        !Array.isArray(snapshot.reviews)) invalid();
    const comments = [...snapshot.comments].sort((a, b) => a.id - b.id);
    const reviews = [...snapshot.reviews].sort((a, b) => a.id - b.id);
    const summaryComment = comments.find((c) =>
      validSummaryComment(c, expectation, snapshot.viewerLogin));
    const reviewRecord = reviews.find((r) => validReview(r, expectation, snapshot.viewerLogin));
    const fallback = reviewRecord?.body.includes(summaryMarker(expectation.runFingerprint)) === true;
    const summary = summaryComment !== undefined
      ? freeze({ id: summaryComment.id, url: summaryComment.htmlUrl,
          source: "file-comment" as const, replyTargetId: summaryComment.id })
      : fallback && reviewRecord !== undefined
        ? freeze({ id: reviewRecord.id, url: reviewRecord.htmlUrl,
            source: "review-body" as const, replyTargetId: null }) : null;
    const review = reviewRecord === undefined ? null : freeze({ id: reviewRecord.id,
      url: reviewRecord.htmlUrl, state: expectation.expectedReviewState });
    if (review !== null && summary === null) invalid();
    const reportedErrors = summary?.replyTargetId === null || summary === null ? []
      : STABLE_PUBLICATION_ERROR_CODES.filter((code) => comments.some((c) =>
          validErrorReply(c, expectation, snapshot.viewerLogin, summary.replyTargetId as number) &&
          c.body.includes(errorMarker(expectation.runFingerprint, code))));
    return freeze({ summary, review, reportedErrors: Object.freeze(reportedErrors) });
  }

  export function decidePublicationResume(
    expectation: PublicationExpectation, state: PublicationState,
    eligibleThreadCount: number, summaryUnavailable = false,
  ): Readonly<{ next: ResumeMutation }> {
    assertExpectation(expectation);
    if (!Number.isSafeInteger(eligibleThreadCount) || eligibleThreadCount < 0) invalid();
    if (expectation.summaryDestination === "file-comment" && state.summary === null &&
        !summaryUnavailable) return freeze({ next: "create-summary" });
    if (state.review === null) return freeze({ next: "publish-review" });
    if (eligibleThreadCount > 0) return freeze({ next: "resolve-threads" });
    return freeze({ next: "complete" });
  }
  export function shouldPostError(
    state: PublicationState, code: StablePublicationErrorCode,
  ): boolean {
    if (!STABLE_PUBLICATION_ERROR_CODES.includes(code)) invalid();
    return state.summary?.replyTargetId !== null && state.summary !== null &&
      !state.reportedErrors.includes(code);
  }
  ```

  Task 005 owns `summaryUnavailable` after summary failure. It must reconcile
  before each mutation and execute only `next`; never rewrite Task 003's plan.

- [ ] **Step 5: Run the focused test and confirm GREEN.**

  ```sh
  node --test plugins/lgtm/tests/publication-state.test.ts
  ```

  Expect exit `0` and `# fail 0`; no test starts a shell or writes to GitHub.

- [ ] **Step 6: Run the complete repository test suite.**

  ```sh
  npm test
  ```

  Expect exit `0`, `# fail 0`, and at least `95%` line/function coverage; this
  also proves preserved object `GhRunner` consumers and `gh.ts` exports.

- [ ] **Step 7: Validate the marketplace manifests.**

  ```sh
  npm run validate
  ```

  Expect exit `0` and `All marketplace and plugin manifests are valid.` This is
  manifest validation after Task 001's bootstrap, not typecheck/lint/format.

- [ ] **Step 8: Verify a clean staging boundary, stage exactly the three frontmatter files, verify again, and commit.**

  ```sh
  git diff --cached --name-only
  git add plugins/lgtm/scripts/lib/publication-state.ts plugins/lgtm/scripts/lib/gh.ts plugins/lgtm/tests/publication-state.test.ts
  git diff --cached --name-only
  git commit -m "feat(lgtm): reconcile github publication state"
  ```

  The first staged-name command must be empty or stop; the second must print:

  ```text
  plugins/lgtm/scripts/lib/gh.ts
  plugins/lgtm/scripts/lib/publication-state.ts
  plugins/lgtm/tests/publication-state.test.ts
  ```

  Expect exit `0`, that exact subject, and `3 files changed`.
