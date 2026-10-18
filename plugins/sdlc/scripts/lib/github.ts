import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { requireThat, text, type Profile, type Run } from './contracts.ts';
import { output, type Runner } from './process.ts';
import { blockers, verificationProblems } from './workflow.ts';

function repository(profile: Profile): string { return `${profile.githubHost}/${profile.repository}`; }

export function preflight(profile: Profile, root: string, runner: Runner): { defaultBranch: string } {
  output(runner, 'gh', ['auth', 'status', '--hostname', profile.githubHost], root);
  const remote = output(runner, 'git', ['remote', 'get-url', 'origin'], root).replace(/\.git$/, '').replace(/\/$/, '');
  const expected = `${profile.githubHost}/${profile.repository}`;
  requireThat(remote === `https://${expected}` || remote === `git@${profile.githubHost}:${profile.repository}` || remote === `ssh://git@${expected}`, 'origin differs from configured GitHub repository');
  const info = JSON.parse(output(runner, 'gh', ['repo', 'view', repository(profile), '--json', 'nameWithOwner,defaultBranchRef'], root));
  requireThat(info.nameWithOwner === profile.repository, 'GitHub repository mismatch');
  return { defaultBranch: text(info.defaultBranchRef?.name, 'default branch') };
}

export function codeRevision(run: Run, root: string, runner: Runner): string {
  const branch = output(runner, 'git', ['branch', '--show-current'], root);
  requireThat(branch === run.branch, 'wrong feature branch');
  requireThat(output(runner, 'git', ['status', '--porcelain'], root) === '', 'commit project changes before capturing evidence');
  return output(runner, 'git', ['rev-parse', 'HEAD'], root);
}

export function prepareBranch(profile: Profile, run: Run, root: string, runner: Runner): void {
  requireThat(run.mode === 'develop' && ['context', 'implementation'].includes(run.phase) && blockers(run).length === 0, 'branch creation requires an eligible development request');
  const { defaultBranch } = preflight(profile, root, runner);
  requireThat(output(runner, 'git', ['status', '--porcelain'], root) === '', 'working tree must be clean before creating a branch');
  if (output(runner, 'git', ['branch', '--show-current'], root) === run.branch) return;
  output(runner, 'git', ['fetch', 'origin', defaultBranch], root);
  output(runner, 'git', ['switch', '-c', run.branch, `origin/${defaultBranch}`], root);
}

export function ensurePullRequest(profile: Profile, run: Run, root: string, title: string, body: string, runner: Runner): NonNullable<Run['pr']> {
  requireThat(run.mode === 'develop' && ['verification', 'pull_request', 'ready'].includes(run.phase), 'PR requires development scope and committed implementation');
  requireThat(blockers(run).length === 0, 'resolve blockers before publishing code');
  const { defaultBranch } = preflight(profile, root, runner);
  const head = codeRevision(run, root, runner);
  requireThat(head === run.head, 'code changed; capture and verify the new revision');
  const repo = repository(profile);
  const listArgs = ['pr', 'list', '--repo', repo, '--state', 'all', '--head', run.branch, '--base', defaultBranch, '--json', 'number,url,state,headRefOid,isDraft,headRepositoryOwner'];
  let prs = JSON.parse(output(runner, 'gh', listArgs, root));
  requireThat(Array.isArray(prs) && prs.length <= 1, 'multiple PRs for this branch; reconcile before publishing');
  if (prs.length) {
    requireThat(prs[0].state === 'OPEN', 'existing PR is closed or merged; do not create a duplicate');
    requireThat(prs[0].headRepositoryOwner?.login === profile.repository.split('/')[0], 'PR head comes from another owner');
  }
  // Push is repeatable. If PR creation succeeded but the response was lost, the next list recovers it.
  output(runner, 'git', ['push', '-u', 'origin', run.branch], root);
  if (!prs.length) {
    const directory = mkdtempSync(join(tmpdir(), 'sdlc-pr-'));
    try {
      const bodyFile = join(directory, 'body.md');
      writeFileSync(bodyFile, text(body, 'PR body'));
      output(runner, 'gh', ['pr', 'create', '--repo', repo, '--base', defaultBranch, '--head', run.branch, '--draft', '--title', text(title), '--body-file', bodyFile], root);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
  prs = JSON.parse(output(runner, 'gh', listArgs, root));
  requireThat(prs.length === 1 && prs[0].state === 'OPEN' && prs[0].headRefOid === head, 'PR not yet observable at current revision; resume later');
  const pr = prs[0];
  requireThat(pr.headRepositoryOwner?.login === profile.repository.split('/')[0], 'PR head comes from another owner');
  const locallyVerified = verificationProblems(run, profile).length === 0;
  const checks = JSON.parse(output(runner, 'gh', ['pr', 'view', String(pr.number), '--repo', repo, '--json', 'statusCheckRollup'], root)).statusCheckRollup;
  // Empty CI is not invented evidence. Local configured checks still apply; every reported remote check must pass.
  requireThat(Array.isArray(checks), 'missing CI observation');
  const requiredPresent = !profile.requireCi || profile.ciChecks.every((name) => checks.some((check: any) => (check.name ?? check.context) === name));
  const ciPassed = requiredPresent && checks.every((check: any) => check.__typename === 'StatusContext'
    ? check.state === 'SUCCESS'
    : check.status === 'COMPLETED' && ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(check.conclusion));
  const shouldBeReady = locallyVerified && ciPassed;
  if (shouldBeReady && pr.isDraft) output(runner, 'gh', ['pr', 'ready', String(pr.number), '--repo', repo], root);
  if (!shouldBeReady && !pr.isDraft) output(runner, 'gh', ['pr', 'ready', String(pr.number), '--repo', repo, '--undo'], root);
  const observed = JSON.parse(output(runner, 'gh', ['pr', 'view', String(pr.number), '--repo', repo, '--json', 'number,url,headRefOid,isDraft'], root));
  requireThat(observed.headRefOid === head && observed.isDraft === !shouldBeReady, 'PR changed during publication; reconcile before continuing');
  return { number: observed.number, url: observed.url, head: observed.headRefOid, draft: observed.isDraft };
}
