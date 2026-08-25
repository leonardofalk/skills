import { spawnSync } from 'node:child_process';

export interface GhResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface GhRunner {
  run(args: string[]): GhResult;
}

/** Exit code returned by run() when the binary itself could not be spawned (mirrors the shell's own "command not found" convention). */
export const GH_NOT_FOUND = 127;

/** Real GhRunner backed by spawnSync. `bin` defaults to "gh" but is injectable so tests never spawn the real gh binary. */
export class SpawnGhRunner implements GhRunner {
  private readonly bin: string;

  constructor(bin: string = 'gh') {
    this.bin = bin;
  }

  run(args: string[]): GhResult {
    const proc = spawnSync(this.bin, args, { encoding: 'utf8' });
    if (proc.error) {
      return { code: GH_NOT_FOUND, stdout: '', stderr: proc.error.message };
    }
    return { code: proc.status ?? GH_NOT_FOUND, stdout: proc.stdout ?? '', stderr: proc.stderr ?? '' };
  }
}

export interface GhVersion {
  major: number;
  minor: number;
  patch: number;
}

const VERSION_RE = /^gh version (\d+)\.(\d+)\.(\d+)/;

/** Parses the first line of `gh --version` output (e.g. "gh version 2.63.0 (2025-01-01)"). Returns null when the text does not match. */
export function parseGhVersion(stdout: string): GhVersion | null {
  const match = VERSION_RE.exec(stdout);
  if (match === null) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

/** Negative when a < b, positive when a > b, zero when equal. Compares major, then minor, then patch. */
export function compareVersions(a: GhVersion, b: GhVersion): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

export interface GhAuthStatus {
  host: string;
  account: string;
  scopes: string[];
}

const HOST_ACCOUNT_RE = /Logged in to (\S+) account (\S+)/g;
const SCOPES_RE = /Token scopes:\s*(.*)/;

/** Parses `gh auth status` stdout into one entry per authenticated host block; returns [] when no host is logged in. */
export function parseGhAuthStatus(stdout: string): GhAuthStatus[] {
  const matches = [...stdout.matchAll(HOST_ACCOUNT_RE)];
  return matches.map((match, i) => {
    const start = match.index ?? 0;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? stdout.length) : stdout.length;
    const block = stdout.slice(start, end);
    const scopesMatch = SCOPES_RE.exec(block);
    const scopes = scopesMatch === null
      ? []
      : scopesMatch[1]
          .split(',')
          .map((s) => s.trim().replace(/^'|'$/g, ''))
          .filter((s) => s.length > 0);
    return { host: match[1], account: match[2], scopes };
  });
}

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
function rawRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return boundary("github_response_invalid");
  return value as Record<string, unknown>;
}
function flattenedPages(value: unknown): readonly unknown[] {
  if (!Array.isArray(value) || value.some((page) => !Array.isArray(page))) return boundary("github_response_invalid");
  return Object.freeze(value.flat());
}
function authorLogin(value: Record<string, unknown>): unknown {
  if (value.user === null) return null;
  return rawRecord(value.user).login;
}
function projectedComment(value: unknown): Record<string, unknown> {
  const raw = rawRecord(value);
  return { id: raw.id, body: raw.body, html_url: raw.html_url, author_login: authorLogin(raw),
    commit_id: raw.commit_id, path: raw.path, line: raw.line, side: raw.side,
    subject_type: raw.subject_type, in_reply_to_id: raw.in_reply_to_id };
}
function projectedReview(value: unknown): Record<string, unknown> {
  const raw = rawRecord(value);
  return { id: raw.id, body: raw.body, html_url: raw.html_url, author_login: authorLogin(raw),
    commit_id: raw.commit_id, state: raw.state };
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
    `repos/{owner}/{repo}/pulls/${pr}/comments`]);
  const reviewsRaw = json(runner, ["api", "--paginate", "--slurp",
    `repos/{owner}/{repo}/pulls/${pr}/reviews`]);
  return Object.freeze({ pr, viewerLogin: login(viewer.login, false) as string,
    comments: Object.freeze(flattenedPages(commentsRaw).map((v) => commentRecord(projectedComment(v), pr))),
    reviews: Object.freeze(flattenedPages(reviewsRaw).map((v) => reviewRecord(projectedReview(v), pr))) });
}
