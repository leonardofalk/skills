import { spawn } from 'node:child_process';
import { isDemandItem } from './demand-source.ts';
import type { DemandItem } from './types.ts';

export interface GhResult { code: number; stdout: string; stderr: string }
export type GhRunner = (args: string[], stdin: string) => Promise<GhResult>;

/* node:coverage disable */
export const defaultGhRunner: GhRunner = (args, stdin) =>
  new Promise((resolve) => {
    const child = spawn('gh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', (err) => resolve({ code: 1, stdout, stderr: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.end(stdin);
  });
/* node:coverage enable */

interface ParsedRef { owner: string; repo: string; number: number }

const BARE_NUMBER_RE = /^\d+$/;
const OWNER_REPO_HASH_RE = /^([^/\s#]+)\/([^/\s#]+)#(\d+)$/;
const ISSUE_URL_RE = /^https:\/\/github\.com\/([^/\s#]+)\/([^/\s#]+)\/issues\/(\d+)\/?$/;

function parseRef(ref: string, currentOwner: string, currentRepo: string): ParsedRef {
  const trimmed = ref.trim();
  if (BARE_NUMBER_RE.test(trimmed)) {
    return { owner: currentOwner, repo: currentRepo, number: Number(trimmed) };
  }
  const urlMatch = ISSUE_URL_RE.exec(trimmed);
  if (urlMatch) {
    return { owner: urlMatch[1], repo: urlMatch[2], number: Number(urlMatch[3]) };
  }
  const shortMatch = OWNER_REPO_HASH_RE.exec(trimmed);
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2], number: Number(shortMatch[3]) };
  }
  throw new Error(
    `github-issue: could not parse ref "${ref}" (expected a bare issue number, "owner/repo#N", or a github.com issue URL)`,
  );
}

interface GhIssueViewJson {
  title: string;
  body: string;
  url: string;
  comments: Array<{ body: string }>;
}

export async function resolveOne(ref: string, gh: GhRunner = defaultGhRunner): Promise<DemandItem> {
  const repoRes = await gh(['repo', 'view', '--json', 'nameWithOwner'], '');
  if (repoRes.code !== 0) {
    throw new Error(`github-issue: gh repo view failed (exit ${repoRes.code}): ${repoRes.stderr.trim()}`);
  }
  const { nameWithOwner } = JSON.parse(repoRes.stdout) as { nameWithOwner: string };
  const [currentOwner, currentRepo] = nameWithOwner.split('/');

  const parsed = parseRef(ref, currentOwner, currentRepo);
  const parsedFullName = `${parsed.owner}/${parsed.repo}`;
  if (parsedFullName !== nameWithOwner) {
    throw new Error(
      `github-issue: ref "${ref}" targets ${parsedFullName}, but Synapse was invoked in ${nameWithOwner}; cross-repo resolution is not supported`,
    );
  }

  const issueRes = await gh(
    ['issue', 'view', String(parsed.number), '--repo', nameWithOwner, '--json', 'title,body,comments,url'],
    '',
  );
  if (issueRes.code !== 0) {
    throw new Error(`github-issue: gh issue view failed (exit ${issueRes.code}): ${issueRes.stderr.trim()}`);
  }
  const issue = JSON.parse(issueRes.stdout) as GhIssueViewJson;

  const candidate = {
    ref: `${nameWithOwner}#${parsed.number}`,
    title: issue.title,
    body: issue.body,
    comments: issue.comments.map((comment) => comment.body),
    url: issue.url,
  };

  if (!isDemandItem(candidate)) {
    throw new Error(`github-issue: gh issue view returned a shape that does not satisfy DemandItem for ${candidate.ref}`);
  }
  return candidate;
}
