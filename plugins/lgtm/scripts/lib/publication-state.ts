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
