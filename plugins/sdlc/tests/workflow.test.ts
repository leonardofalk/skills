import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEvent, startRun, blockers, verificationProblems } from '../scripts/lib/workflow.ts';
import { snapshot } from '../scripts/lib/contracts.ts';
import { NOW, HEAD, NEXT_HEAD, profile, source, initial, step, refined, implementation, verified, artifact, evidence } from './fixtures.ts';

test('refinement is terminal and cannot become implementation or a PR', () => {
  const run = step(refined('refine'), { type: 'advance' });
  assert.equal(run.phase, 'completed');
  for (const event of [
    { type: 'advance' }, { type: 'head', head: HEAD, branch: run.branch },
    { type: 'pr', pr: {} }, { type: 'retry', failureId: 'x' },
  ]) assert.throws(() => step(run, event));
  assert.equal(initial('refine').revision, 0);
  assert.throws(() => artifact(initial('refine'), 'plan'), /scope/);
  assert.throws(() => artifact(initial('refine'), 'learning'), /scope/);
  assert.throws(() => artifact(initial('learn'), 'brief'), /scope/);
});

test('defined feature advances to ready with actual revision, acceptance, review and PR observations', () => {
  let run = verified();
  assert.deepEqual(verificationProblems(run, profile()), []);
  run = step(run, { type: 'advance' });
  assert.equal(run.phase, 'pull_request');
  assert.throws(() => step(run, { type: 'advance' }), /ready PR/);
  run = step(run, { type: 'pr', pr: { number: 5, url: 'https://github.com/team/service/pull/5', head: HEAD, draft: true } });
  assert.throws(() => step(run, { type: 'advance' }), /ready PR/);
  run = step(run, { type: 'pr', pr: { number: 5, url: 'https://github.com/team/service/pull/5', head: HEAD, draft: false } });
  assert.equal(step(run, { type: 'advance' }).phase, 'ready');
});

test('learning finishes its own artifact without implying production Done', () => {
  assert.throws(() => step(initial('learn'), { type: 'advance' }), /learning/);
  const run = step(artifact(initial('learn'), 'learning'), { type: 'advance' });
  assert.equal(run.phase, 'completed');
  assert.equal(run.pr, null);
});

test('incomplete demands stop; only a sourced human answer resolves a critical decision', () => {
  let run = step(refined(), { type: 'decision', decision: { id: 'D1', question: 'Which refund window?', critical: true } });
  assert.deepEqual(blockers(run), ['Which refund window?']);
  assert.throws(() => step(run, { type: 'advance' }), /refund window/);
  assert.throws(() => step(run, { type: 'decision', decision: { id: 'D1', question: 'x', critical: false } }), /downgrade/);
  assert.throws(() => step(run, { type: 'decision', decision: { id: 'D1', question: 'x', critical: true, answer: '24h', actor: 'agent', reference: 'guess' } }), /human/);
  run = step(run, { type: 'decision', decision: { id: 'D1', question: 'Which refund window?', critical: true, answer: '24h', actor: 'Ana', reference: 'jira-comment-3' } });
  assert.equal(step(run, { type: 'advance' }).phase, 'planning');
  run = step(run, { type: 'decision', decision: { id: 'D2', question: 'Local helper name', critical: false, answer: 'refund', actor: 'agent', reference: 'existing convention' } });
  assert.equal(run.decisions.length, 2);
});

test('Jira changes invalidate gates, decisions and code evidence but preserve retry history and branch', () => {
  let run = step(verified(), { type: 'retry', failureId: 'refund' });
  run = step(run, { type: 'decision', decision: { id: 'D1', question: 'Window?', critical: true, answer: '24h', actor: 'Ana', reference: 'comment' } });
  run = step(run, { type: 'observe', source: snapshot(source({ summary: 'Refund within 48 hours' }), profile()) });
  assert.ok(blockers(run).some((b) => b.includes('context changed')));
  assert.throws(() => step(run, { type: 'advance' }), /context changed/);
  const reconciled = step(run, { type: 'reconcile', reason: 'Product changed the window' });
  assert.equal(reconciled.phase, 'context');
  assert.deepEqual(reconciled.evidence, []);
  assert.deepEqual(reconciled.artifacts, {});
  assert.equal(reconciled.decisions[0]?.answer, undefined);
  assert.equal(reconciled.failures.refund, 1);
  assert.equal(reconciled.branch, run.branch);
  assert.equal(run.pendingSource !== null, true, 'input was not mutated');
  const reverted = step(run, { type: 'observe', source: run.source });
  assert.equal(reverted.pendingSource, null);
  assert.throws(() => step(reverted, { type: 'reconcile', reason: 'x' }), /no context change/);
});

test('same semantic context with a new timestamp retains verification', () => {
  const before = verified();
  const run = step(before, { type: 'observe', source: { ...before.source, updatedAt: '2026-10-18T13:00:00Z' } });
  assert.equal(run.phase, before.phase);
  assert.deepEqual(run.evidence, before.evidence);
  assert.throws(() => step(run, { type: 'observe', source: { ...run.source, issue: 'OTHER-1' } }), /change issue/);
});

test('new HEAD discards old verification; wrong branch and stale evidence are rejected', () => {
  const before = verified();
  assert.throws(() => step(before, { type: 'head', branch: 'main', head: HEAD }), /feature branch/);
  assert.throws(() => step(before, { type: 'head', branch: before.branch, head: 'bad' }), /revision/);
  const run = step(before, { type: 'head', branch: before.branch, head: NEXT_HEAD });
  assert.equal(run.phase, 'implementation');
  assert.ok(run.evidence.every((e) => e.head === null));
  assert.ok(verificationProblems(run, profile()).length >= 3);
  assert.throws(() => evidence(run, { head: HEAD }), /another revision/);
  assert.equal(step(before, { type: 'head', branch: before.branch, head: HEAD }).phase, 'verification');
});

test('two correction rounds are persisted; third is refused even after a generic unblock', () => {
  let run = implementation();
  for (let i = 0; i < 2; i++) run = step(run, { type: 'retry', failureId: 'regression' });
  run = step(run, { type: 'block', reason: 'regression unresolved' });
  assert.throws(() => step(run, { type: 'advance' }), /unresolved/);
  run = step(run, { type: 'unblock', reason: 'external dependency restored' });
  assert.throws(() => step(run, { type: 'retry', failureId: 'regression' }), /limit/);
});

test('all verification conditions must pass before publication readiness', () => {
  let run = step(implementation(), { type: 'head', branch: 'feature/team-1', head: HEAD });
  run = step(run, { type: 'advance' });
  assert.throws(() => step(run, { type: 'advance' }), /Check pending/);
  run = evidence(run, { outcome: 'failed' });
  assert.ok(verificationProblems(run, profile()).includes('Unresolved verification evidence'));
  assert.throws(() => step(run, { type: 'pr', pr: { number: 1, url: 'https://github.com/team/service/pull/1', head: HEAD, draft: false } }), /without verification/);
  assert.ok(verificationProblems(initial(), profile()).includes('No captured code revision'));
  assert.ok(verificationProblems(initial(), profile()).includes('No acceptance criteria'));
});

test('prerequisites, accepted criteria and evidence types are enforced', () => {
  assert.throws(() => step(step(initial(), { type: 'advance' }), { type: 'advance' }), /brief/);
  assert.throws(() => step(step(refined(), { type: 'criteria', values: ['AC-2'] }), { type: 'advance' }), /gate/);
  const planned = step(refined(), { type: 'advance' });
  assert.equal(step(planned, { type: 'criteria', values: ['AC-2'] }).phase, 'refinement');
  assert.throws(() => step(planned, { type: 'advance' }), /plan artifact/);
  assert.throws(() => step(implementation(), { type: 'advance' }), /capture/);
  assert.throws(() => step(implementation(), { type: 'criteria', values: ['AC-2'] }), /reconcile/);
  assert.throws(() => evidence(initial(), { criteria: [] }), /revision/);
  for (const overrides of [{ kind: 'fake' }, { outcome: 'unknown' }, { criteria: ['bogus'] }, { id: 'ready/bogus', kind: 'gate', head: null, criteria: [] }, { id: 'review/risk', kind: 'gate', head: null, criteria: [] }]) {
    assert.throws(() => evidence(verified(), overrides));
  }
});

test('invalid events, artifact escapes, PR metadata and profile drift fail closed', () => {
  for (const event of [
    { type: 'unknown' }, { type: 'artifact', kind: 'fake' },
    { type: 'artifact', kind: 'brief', path: '../secret', hash: 'c'.repeat(64) },
    { type: 'artifact', kind: 'brief', path: '.sdlc/work/TEAM-1/brief.md', hash: 'bad' },
    { type: 'decision', decision: { id: 'x', question: 'x', critical: 'yes' } },
  ]) assert.throws(() => step(initial(), event));
  for (const pr of [
    { number: 0, draft: true },
    { number: 1, draft: true, head: NEXT_HEAD },
    { number: 1, draft: true, head: HEAD, url: 'https://other.example/pr/1' },
  ]) assert.throws(() => step(verified(), { type: 'pr', pr }));
  assert.throws(() => applyEvent(initial(), { ...profile(), team: 'new' }, { type: 'advance' }, NOW), /profile changed/);
  assert.throws(() => startRun(profile(), snapshot(source(), profile()), 'invalid' as never, NOW), /mode/);
});

test('later failures and changed decisions revoke ready state instead of reporting stale success', () => {
  const ready = { ...verified(), phase: 'ready' as const };
  assert.equal(evidence(ready, { outcome: 'failed' }).phase, 'verification');
  assert.equal(evidence(ready, { id: 'ready/acceptance', kind: 'gate', head: null, criteria: [], outcome: 'failed' }).phase, 'refinement');
  const decision = { id: 'D-new', critical: true, question: 'Expand the public contract?' };
  const changed = step(ready, { type: 'decision', decision });
  assert.equal(changed.phase, 'refinement'); assert.deepEqual(changed.evidence, []);
  assert.equal(changed.artifacts.brief, undefined);
  const unchanged = step(changed, { type: 'decision', decision });
  assert.equal(unchanged.phase, 'refinement');
});

test('changing a brief or plan invalidates dependent work; merely recording the same artifact does not', () => {
  const run = verified();
  const change = (kind: string) => step(run, { type: 'artifact', kind, path: `.sdlc/work/TEAM-1/${kind}.md`, hash: 'd'.repeat(64) });
  const brief = change('brief');
  assert.equal(brief.phase, 'refinement'); assert.deepEqual(brief.criteria, []); assert.equal(brief.artifacts.plan, undefined);
  const plan = change('plan');
  assert.equal(plan.phase, 'planning'); assert.ok(plan.evidence.every((e) => e.head === null));
  assert.equal(artifact(run, 'plan').phase, 'verification');
});
