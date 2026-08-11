import { spawn } from 'node:child_process';

export interface GhResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type GhRunner = (args: string[], stdin: string) => Promise<GhResult>;

/* node:coverage disable */
export const defaultGhRunner: GhRunner = (args, stdin) =>
  new Promise((resolve) => {
    const child = spawn('gh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => resolve({ code: 1, stdout, stderr: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.end(stdin);
  });
/* node:coverage enable */

export interface PreflightResult {
  ok: boolean;
  message?: string;
}

interface RepoViewJson {
  nameWithOwner: string;
  defaultBranchRef: { name: string };
}

interface BranchProtectionJson {
  required_pull_request_reviews?: {
    required_approving_review_count?: number | null;
  } | null;
}

function remediation(nameWithOwner: string, branch: string): string {
  return (
    `synapse: repo ${nameWithOwner} branch "${branch}" does not require at least one approving ` +
    `review before merge. Configure required-approval branch protection on "${branch}" before ` +
    `running Synapse autonomously.`
  );
}

/** Runs the Decision-14 gate: refuses loudly unless the current repo's default branch has required-approval branch protection configured. */
export async function runPreflightChecks(gh: GhRunner = defaultGhRunner): Promise<PreflightResult> {
  const repoRes = await gh(['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef'], '');
  if (repoRes.code !== 0) {
    return { ok: false, message: `synapse: gh repo view failed (exit ${repoRes.code}): ${repoRes.stderr.trim()}` };
  }
  const { nameWithOwner, defaultBranchRef } = JSON.parse(repoRes.stdout) as RepoViewJson;
  const branch = defaultBranchRef.name;

  const protectionRes = await gh(['api', `repos/${nameWithOwner}/branches/${branch}/protection`], '');
  if (protectionRes.code !== 0) {
    if (protectionRes.stderr.includes('404')) {
      return { ok: false, message: remediation(nameWithOwner, branch) };
    }
    return {
      ok: false,
      message: `synapse: gh api branch protection check failed (exit ${protectionRes.code}): ${protectionRes.stderr.trim()}`,
    };
  }

  const protection = JSON.parse(protectionRes.stdout) as BranchProtectionJson;
  const count = protection.required_pull_request_reviews?.required_approving_review_count;
  if (count === undefined || count === null || count < 1) {
    return { ok: false, message: remediation(nameWithOwner, branch) };
  }

  return { ok: true };
}

export async function main(gh: GhRunner = defaultGhRunner): Promise<number> {
  const result = await runPreflightChecks(gh);
  if (result.ok) {
    process.stdout.write('synapse: branch protection OK\n');
    return 0;
  }
  process.stderr.write(`${result.message}\n`);
  return 1;
}

if (import.meta.main) process.exit(await main());
