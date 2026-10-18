import test from 'node:test';
import assert from 'node:assert/strict';
import { managedBody, preparePublication, confirmPublication } from '../scripts/lib/publications.ts';
import { NOW, initial, verified, step, refined } from './fixtures.ts';

test('managed publication preserves human text and detects intervening edits/removal', () => {
  const first = managedBody('Human introduction', 'TEAM-1', 'Current summary');
  const humanBody = `${first.body}\nHuman footer`;
  const replay = managedBody(humanBody, 'TEAM-1', 'Current summary');
  assert.equal(replay.changed, false);
  const update = managedBody(humanBody, 'TEAM-1', 'New summary', first.hash);
  assert.ok(update.body.startsWith('Human introduction'));
  assert.ok(update.body.endsWith('Human footer'));
  assert.throws(() => managedBody(humanBody.replace('Current summary', 'Human correction'), 'TEAM-1', 'New summary', first.hash), /changed/);
  assert.throws(() => managedBody('Removed block', 'TEAM-1', 'New summary', first.hash), /removed/);
  assert.throws(() => managedBody(first.body.replace(':end', ':missing'), 'TEAM-1', 'x'), /incomplete/);
  assert.throws(() => managedBody(first.body + first.body, 'TEAM-1', 'x'), /ambiguous/);
  assert.throws(() => managedBody('', '../x', 'x'), /marker/);
  assert.throws(() => managedBody('', 'TEAM-1', '<!-- sdlc:TEAM-1:end -->'), /reserved/);
  assert.ok(managedBody('', 'TEAM-1', 'Summary').body.startsWith('<!--'));
});

test('uncertain writes reconcile, confirmed writes skip, receipts cannot be silently replaced', () => {
  const run = initial();
  const input = { id: 'refined-v1', kind: 'jira-comment', payload: { body: 'Summary' }, sourceFingerprint: run.source.fingerprint };
  const prepared = preparePublication(run, input, NOW);
  assert.equal(prepared.action, 'publish');
  assert.deepEqual(prepared.run.operations[0]?.payload, input.payload, 'resume retains the exact planned payload');
  assert.equal(prepared.marker, 'sdlc:TEAM-1:refined-v1');
  assert.equal(preparePublication(prepared.run, input, NOW).action, 'reconcile');
  const confirmed = confirmPublication(prepared.run, input.id, 'jira-comment-123', NOW);
  assert.equal(preparePublication(confirmed, input, NOW).action, 'skip');
  assert.equal(confirmPublication(confirmed, input.id, 'jira-comment-123', NOW).operations.length, 1);
  assert.throws(() => confirmPublication(confirmed, input.id, 'different-comment', NOW), /conflicts/);
  assert.throws(() => confirmPublication(run, 'unknown', 'receipt', NOW), /unknown/);
  assert.throws(() => preparePublication(confirmed, { ...input, payload: { body: 'Different' } }, NOW), /different payload/);
  assert.throws(() => preparePublication(run, { ...input, sourceFingerprint: 'old' }, NOW), /stale/);
  assert.throws(() => preparePublication(run, { ...input, kind: 'slack-message' }, NOW), /unsupported/);
  assert.throws(() => preparePublication(run, { ...input, id: '../x' }, NOW), /operation id/);
  assert.throws(() => preparePublication({ ...run, pendingSource: run.source }, input, NOW), /reconcile/);
});

test('incomplete briefs may publish their questions but cannot transition or declare Done', () => {
  const blocked = step(initial(), { type: 'block', reason: 'Need product decision' });
  const input = { id: 'question', kind: 'jira-comment', payload: { body: 'Unresolved question' }, sourceFingerprint: blocked.source.fingerprint };
  assert.equal(preparePublication(blocked, input, NOW).action, 'publish');
  assert.throws(() => preparePublication(blocked, { ...input, kind: 'jira-transition', payload: { target: 'ready' } }, NOW), /blockers/);
  const refine = step(refined('refine'), { type: 'advance' });
  assert.equal(preparePublication(refine, { ...input, kind: 'jira-transition', payload: { target: 'ready' } }, NOW).action, 'publish');
  const plan = step(refined(), { type: 'advance' });
  assert.equal(preparePublication(plan, { ...input, kind: 'jira-transition', payload: { target: 'ready' } }, NOW).action, 'publish');
  const run = verified();
  assert.equal(preparePublication(run, { ...input, kind: 'jira-transition', payload: { target: 'inProgress' } }, NOW).action, 'publish');
  for (const target of ['inReview', 'done', 'invented']) assert.throws(() => preparePublication(run, { ...input, kind: 'jira-transition', payload: { target } }, NOW), /lacks evidence/);
  const ready = { ...run, phase: 'ready' as const, pr: { number: 1, url: 'https://github.com/team/service/pull/1', head: run.head!, draft: false } };
  assert.equal(preparePublication(ready, { ...input, kind: 'jira-transition', payload: { target: 'inReview' } }, NOW).action, 'publish');
});
