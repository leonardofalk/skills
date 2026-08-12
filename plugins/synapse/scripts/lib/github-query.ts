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

const REPO_QUALIFIER_RE = /\brepo:(\S+)/i;

interface GhIssueListItem {
  number: number;
  title: string;
  body: string;
  url: string;
  comments: Array<{ body: string }>;
}

export async function resolveMany(query: string, gh: GhRunner = defaultGhRunner): Promise<DemandItem[]> {
  const repoRes = await gh(['repo', 'view', '--json', 'nameWithOwner'], '');
  if (repoRes.code !== 0) {
    throw new Error(`github-query: gh repo view failed (exit ${repoRes.code}): ${repoRes.stderr.trim()}`);
  }
  const { nameWithOwner } = JSON.parse(repoRes.stdout) as { nameWithOwner: string };

  const qualifierMatch = REPO_QUALIFIER_RE.exec(query);
  if (qualifierMatch) {
    const queriedRepo = qualifierMatch[1];
    if (queriedRepo !== nameWithOwner) {
      throw new Error(
        `github-query: query "${query}" targets ${queriedRepo}, but Synapse was invoked in ${nameWithOwner}; cross-repo resolution not supported`,
      );
    }
  }

  const listRes = await gh(
    ['issue', 'list', '--search', query, '--json', 'number,title,body,comments,url'],
    '',
  );
  if (listRes.code !== 0) {
    throw new Error(`github-query: gh issue list failed (exit ${listRes.code}): ${listRes.stderr.trim()}`);
  }
  const items = JSON.parse(listRes.stdout) as GhIssueListItem[];

  const results: DemandItem[] = [];
  for (const item of items) {
    const candidate = {
      ref: `${nameWithOwner}#${item.number}`,
      title: item.title,
      body: item.body,
      comments: (item.comments ?? []).map((comment) => comment.body),
      url: item.url,
    };
    if (isDemandItem(candidate)) {
      results.push(candidate);
    } else {
      console.error(`github-query: skipping malformed result ${candidate.ref} (does not satisfy DemandItem)`);
    }
  }
  return results;
}
