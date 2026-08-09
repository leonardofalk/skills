import { parseMarkers } from './fingerprint.ts';

export const REVIEW_THREADS_QUERY = `query ReviewThreads($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviewThreads(first: 100) {
        nodes {
          id
          isResolved
          isOutdated
          comments(first: 50) {
            nodes {
              author { login }
              body
            }
          }
        }
      }
    }
  }
}`;

export const RESOLVE_REVIEW_THREAD_MUTATION = `mutation ResolveReviewThread($threadId: ID!) {
  resolveReviewThread(input: { threadId: $threadId }) {
    thread { id isResolved }
  }
}`;

export interface ReviewThreadComment {
  authorLogin: string | null;
  body: string;
}
export interface ReviewThread {
  id: string;
  isResolved: boolean;
  isOutdated: boolean;
  comments: ReviewThreadComment[];
}

export class ThreadsParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ThreadsParseError';
  }
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new ThreadsParseError(`expected an object at ${path}`);
  return value as Record<string, unknown>;
}
function str(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new ThreadsParseError(`expected a string at ${path}`);
  return value;
}
function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new ThreadsParseError(`expected a boolean at ${path}`);
  return value;
}

function toComment(node: unknown, path: string): ReviewThreadComment {
  const c = record(node, path);
  const author = c.author;
  const authorLogin = author === null || author === undefined
    ? null
    : str(record(author, `${path}.author`).login, `${path}.author.login`);
  return { authorLogin, body: str(c.body, `${path}.body`) };
}

function toThread(node: unknown, path: string): ReviewThread {
  const t = record(node, path);
  const commentNodes = record(t.comments, `${path}.comments`).nodes;
  if (!Array.isArray(commentNodes)) throw new ThreadsParseError(`expected an array at ${path}.comments.nodes`);
  return {
    id: str(t.id, `${path}.id`),
    isResolved: bool(t.isResolved, `${path}.isResolved`),
    isOutdated: bool(t.isOutdated, `${path}.isOutdated`),
    comments: commentNodes.map((n, i) => toComment(n, `${path}.comments.nodes[${i}]`)),
  };
}

/** Validates and reshapes the raw `gh api graphql` JSON for REVIEW_THREADS_QUERY. Throws ThreadsParseError on any unexpected shape — external data is never trusted. */
export function parseThreads(json: unknown): ReviewThread[] {
  const root = record(json, 'root');
  const pullRequest = record(record(record(root.data, 'data').repository, 'data.repository').pullRequest, 'data.repository.pullRequest');
  const nodes = record(pullRequest.reviewThreads, 'data.repository.pullRequest.reviewThreads').nodes;
  if (!Array.isArray(nodes)) throw new ThreadsParseError('expected an array at data.repository.pullRequest.reviewThreads.nodes');
  return nodes.map((n, i) => toThread(n, `data.repository.pullRequest.reviewThreads.nodes[${i}]`));
}

/**
 * Decision 14 guard: a thread may be auto-resolved only when it is
 * not already resolved, its first comment's marker fingerprint is
 * stale (task 7's `parseMarkers`), and every comment in the thread —
 * not just the first — was authored by the account this script runs
 * as. A single reply from anyone else means a live human
 * conversation, and the thread is left alone.
 */
export function isResolvable(thread: ReviewThread, staleFingerprints: ReadonlySet<string>, selfLogin: string): boolean {
  if (thread.isResolved) return false;
  const first = thread.comments[0];
  if (first === undefined) return false;
  const [fingerprint] = parseMarkers(first.body);
  if (fingerprint === undefined || !staleFingerprints.has(fingerprint)) return false;
  return thread.comments.every((c) => c.authorLogin === selfLogin);
}
