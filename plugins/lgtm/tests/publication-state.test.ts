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
