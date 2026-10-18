import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshot, type Profile, type Run } from '../scripts/lib/contracts.ts';
import { applyEvent, startRun } from '../scripts/lib/workflow.ts';

export const NOW = '2026-10-18T12:00:00Z';
export const HEAD = 'a'.repeat(40);
export const NEXT_HEAD = 'b'.repeat(40);
export function profile(): Profile {
  return {
    schemaVersion: 1, team: 'Payments', locale: 'pt-BR', repository: 'team/service', githubHost: 'github.com', requireCi: true, ciChecks: ['tests'],
    jira: { projectKey: 'TEAM', baseUrl: 'https://jira.example.com', tools: { readIssue: 'jira_read', updateIssue: 'jira_update' }, states: { ready: '1', inProgress: '2', inReview: '3', done: '4' } },
    roles: { product: 'Ana', design: 'Bea', engineering: 'Caio', qa: 'Dani' },
    gates: { ready: ['acceptance'], review: ['risk'], done: ['released'] },
    checks: [{ id: 'test', command: 'node', args: ['--test'] }],
  };
}
export function source(content: unknown = { summary: 'Refund duplicate payment' }) {
  return { issue: 'TEAM-1', url: 'https://jira.example.com/browse/TEAM-1', updatedAt: NOW, content };
}
export function initial(mode: 'refine' | 'develop' | 'learn' = 'develop'): Run {
  return startRun(profile(), snapshot(source(), profile()), mode, NOW);
}
export function step(run: Run, event: any): Run { return applyEvent(run, profile(), event, NOW); }
export function artifact(run: Run, kind = 'brief'): Run {
  return step(run, { type: 'artifact', kind, path: `.sdlc/work/TEAM-1/${kind}.md`, hash: 'c'.repeat(64) });
}
export function evidence(run: Run, overrides: Record<string, unknown> = {}): Run {
  return step(run, { type: 'evidence', evidence: { id: 'test', kind: 'check', outcome: 'passed', reference: 'test.log', summary: 'Refund regression passes', head: run.head, criteria: ['AC-1'], ...overrides } });
}
export function refined(mode: 'refine' | 'develop' = 'develop'): Run {
  let run = artifact(initial(mode));
  run = step(run, { type: 'criteria', values: ['AC-1'] });
  run = step(run, { type: 'advance' });
  return evidence(run, { id: 'ready/acceptance', kind: 'gate', head: null, criteria: [] });
}
export function implementation(): Run {
  let run = step(refined(), { type: 'advance' });
  run = artifact(run, 'plan');
  return step(run, { type: 'advance' });
}
export function verified(): Run {
  let run = step(implementation(), { type: 'head', head: HEAD, branch: 'feature/team-1' });
  run = evidence(run);
  run = evidence(run, { id: 'review', kind: 'review', criteria: [] });
  run = evidence(run, { id: 'review/risk', kind: 'gate', criteria: [] });
  return step(run, { type: 'advance' });
}
export function tempProject() {
  const root = mkdtempSync(join(tmpdir(), 'sdlc-test-'));
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
