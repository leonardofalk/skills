import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { requireThat, type Profile, type Run } from './contracts.ts';
import { applyEvent, blockers } from './workflow.ts';
import { codeRevision } from './github.ts';
import { Store } from './store.ts';
import type { Runner } from './process.ts';

export function runChecks(run: Run, profile: Profile, links: Record<string, string[]>, store: Store, runner: Runner, now: string): Run {
  requireThat(run.mode === 'develop' && ['implementation', 'verification', 'pull_request', 'ready'].includes(run.phase), 'checks require development scope');
  requireThat(blockers(run).length === 0, 'resolve blockers before running checks');
  const head = codeRevision(run, store.root, runner);
  requireThat(head === run.head, 'capture current code revision before checks');
  for (const [id, criteria] of Object.entries(links)) {
    requireThat(profile.checks.some((c) => c.id === id) && Array.isArray(criteria) && criteria.every((c) => run.criteria.includes(c)), 'invalid check-to-acceptance mapping');
  }
  let next = run;
  for (const check of profile.checks) {
    const result = runner(check.command, check.args, store.root);
    const reference = `.sdlc/local/evidence/${run.issue}/${randomUUID()}.log`;
    const path = store.path(reference);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${result.stdout}\n${result.stderr}`, { mode: 0o600 });
    next = applyEvent(next, profile, { type: 'evidence', evidence: {
      id: check.id, kind: 'check', outcome: result.status === 0 ? 'passed' : 'failed',
      reference, summary: `${check.command}: exit ${result.status}`, head, criteria: links[check.id] ?? [],
    } }, now);
  }
  // A command that rewrites tracked files or changes HEAD invalidates this batch.
  requireThat(codeRevision(run, store.root, runner) === head, 'checks changed the code revision; commit and rerun');
  return next;
}
