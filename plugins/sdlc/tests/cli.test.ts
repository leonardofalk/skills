import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { execute, main } from '../scripts/sdlc.ts';
import { Store } from '../scripts/lib/store.ts';
import { hash, type Run } from '../scripts/lib/contracts.ts';
import { processRunner } from '../scripts/lib/process.ts';
import { NOW, profile, source, tempProject, initial, verified, HEAD } from './fixtures.ts';
import { fakeGitHub } from './fake-github.ts';

test('CLI implements refinement, scoped handoff, delivery, publication recovery and learning', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const fake = fakeGitHub();
  const call = (command: string, input: unknown): any => execute(command, root, input, fake.runner, NOW);
  call('configure', { profile: profile() });
  assert.equal(call('doctor', {}).jiraVerified, false);
  let { run, lease } = call('start', { mode: 'refine', owner: 'host-a', source: source() });
  const write = (command: string, input: any = {}): any => {
    const result = call(command, { issue: run.issue, revision: run.revision, lease, ...input });
    run = result.run;
    return result;
  };
  const event = (value: unknown) => write('event', { event: value });
  const artifact = (kind: string) => {
    const path = `.sdlc/work/TEAM-1/${kind}.md`;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), `# ${kind}\nReal fixture content\n`);
    event({ type: 'artifact', kind, path });
    assert.equal(run.artifacts[kind].hash, hash(readFileSync(join(root, path), 'utf8')));
  };
  const refine = () => {
    artifact('brief'); event({ type: 'criteria', values: ['AC-1'] }); event({ type: 'advance' });
    event({ type: 'evidence', evidence: { id: 'ready/acceptance', kind: 'gate', outcome: 'passed', reference: 'brief', summary: 'Observed behavior is testable', head: null, criteria: [] } });
    event({ type: 'advance' });
  };
  refine(); assert.equal(run.phase, 'completed');
  assert.throws(() => write('branch'), /development/);
  call('release', { issue: run.issue, lease });
  const next = call('restart', { mode: 'develop', owner: 'host-b', source: source(), revision: run.revision });
  run = next.run; lease = next.lease;
  write('branch'); refine(); artifact('plan'); event({ type: 'advance' });
  write('capture-head');
  assert.throws(() => event({ type: 'head', head: HEAD }), /observation command/);
  assert.throws(() => event({ type: 'evidence', evidence: { kind: 'check' } }), /checks command/);
  write('checks', { links: { test: ['AC-1'] } });
  for (const item of [{ id: 'review', kind: 'review' }, { id: 'review/risk', kind: 'gate' }]) {
    event({ type: 'evidence', evidence: { ...item, outcome: 'passed', reference: 'review.md', summary: 'Agent self-review with actual diff', head: HEAD, criteria: [] } });
  }
  event({ type: 'advance' }); event({ type: 'advance' });
  const bodyFile = '.sdlc/local/pr.md'; writeFileSync(join(root, bodyFile), 'Problem and evidence');
  write('observe', { source: source() });
  write('pr', { title: 'Fix refund', bodyFile }); event({ type: 'advance' });
  assert.equal(run.phase, 'ready');
  assert.equal(run.pr.draft, false);
  const publication = { id: 'review-v1', kind: 'jira-comment', payload: { body: 'PR ready' }, sourceFingerprint: run.source.fingerprint };
  assert.equal(write('prepare-publication', publication).action, 'publish');
  assert.equal(write('prepare-publication', publication).action, 'reconcile');
  write('confirm-publication', { id: publication.id, reference: 'actual-jira-comment-10' });
  assert.equal(write('prepare-publication', publication).action, 'skip');
  call('release', { issue: run.issue, lease });
  const learning = call('restart', { mode: 'learn', source: source(), owner: 'host-c', revision: run.revision });
  run = learning.run; lease = learning.lease; artifact('learning'); event({ type: 'advance' });
  assert.equal(run.phase, 'completed'); call('release', { issue: run.issue, lease });
  const status = call('status', { issue: run.issue });
  assert.deepEqual(status.verificationProblems, []); assert.equal(status.profileChanged, false);
});

test('CLI read-only status, managed blocks, missing input and failures have observable contracts', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const store = new Store(root); store.configure(profile()); store.create(initial(), 'first');
  const before = store.read('.sdlc/local/runs/TEAM-1.json');
  execute('status', root, { issue: 'TEAM-1' });
  assert.equal(store.read('.sdlc/local/runs/TEAM-1.json'), before);
  assert.throws(() => execute('claim', root, { issue: 'TEAM-1', owner: 'other' }), /active writer/);
  const merged: any = execute('managed-body', root, { current: '', id: 'TEAM-1', content: 'Summary' });
  assert.ok(merged.body.includes('Summary'));
  assert.throws(() => execute('managed-body', root, { current: null, id: 'TEAM-1', content: 'x' }));
  assert.throws(() => execute('not-a-command', root, { issue: 'TEAM-1' }), /unknown command/);
  const request = join(root, 'request.json'); writeFileSync(request, JSON.stringify({ issue: 'TEAM-1' }));
  const cli = resolve(import.meta.dirname, '../scripts/sdlc.ts');
  const result = spawnSync(process.execPath, [cli, 'status', root, request], { encoding: 'utf8' });
  assert.equal(result.status, 0); assert.equal(JSON.parse(result.stdout).run.issue, 'TEAM-1');
  const failed = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(failed.status, 1); assert.match(failed.stderr, /usage/);
  const stdout = t.mock.method(process.stdout, 'write', () => true);
  const stderr = t.mock.method(process.stderr, 'write', () => true);
  assert.equal(main(['status', root, request]), 0);
  assert.equal(main([]), 1);
  assert.equal(main(['status', root, join(root, 'missing')]), 1);
  assert.equal(stdout.mock.callCount(), 1); assert.equal(stderr.mock.callCount(), 2);
});

test('resume observes business changes, retains scope and refuses a changed profile', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const store = new Store(root); store.configure(profile());
  const created = store.create(verified(), 'first'); store.release('TEAM-1', created.lease);
  const { run, lease } = execute('claim', root, { issue: 'TEAM-1', owner: 'second' }) as any;
  const changed = execute('observe', root, { issue: run.issue, revision: run.revision, lease, source: source({ summary: 'Changed business intent' }) }) as any;
  assert.ok(changed.run.pendingSource); assert.equal(changed.run.mode, 'develop');
  store.write('.sdlc/config.json', { ...profile(), team: 'Changed policy' });
  assert.equal((execute('status', root, { issue: 'TEAM-1' }) as any).profileChanged, true);
  assert.throws(() => execute('event', root, { issue: run.issue, revision: changed.run.revision, lease, event: { type: 'advance' } }), /profile changed/);
});

test('unrecorded edits to a decision artifact prevent phase advancement', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const store = new Store(root); store.configure(profile());
  const run = initial(); const path = '.sdlc/work/TEAM-1/brief.md';
  mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), 'original');
  run.artifacts.brief = { path, hash: hash('original') };
  const { lease } = store.create(run, 'host');
  writeFileSync(join(root, path), 'human changed the decision');
  assert.throws(() => execute('event', root, { issue: run.issue, revision: run.revision, lease, event: { type: 'advance' } }), /artifact changed/);
  assert.equal(store.run(run.issue).phase, 'context');
});

test('real Git and a real configured check produce revision-bound evidence in a temporary project', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const git = (...args: string[]) => {
    const result = processRunner('git', args, root); assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-b', 'feature/team-1'); git('config', 'user.name', 'SDLC Test'); git('config', 'user.email', 'test@example.invalid');
  const configured = profile(); configured.checks = [{ id: 'test', command: process.execPath, args: ['-e', 'console.log("refund regression passed")'] }];
  const store = new Store(root); store.configure(configured);
  writeFileSync(join(root, 'service.txt'), 'fixture'); git('add', '.'); git('commit', '-m', 'Fixture');
  // Start through the CLI so the shared profile fingerprint is derived from actual configuration.
  const created = execute('start', root, { mode: 'develop', owner: 'real-local', source: source() }) as any;
  const run: Run = { ...verified(), profileHash: created.run.profileHash, revision: created.run.revision, head: git('rev-parse', 'HEAD'), artifacts: {} };
  store.write('.sdlc/local/runs/TEAM-1.json', run);
  const checked = execute('checks', root, { issue: run.issue, revision: run.revision, lease: created.lease, links: { test: ['AC-1'] } }) as any;
  const proof = checked.run.evidence.find((e: any) => e.kind === 'check');
  assert.equal(proof.head, git('rev-parse', 'HEAD'));
  assert.match(readFileSync(join(root, proof.reference), 'utf8'), /refund regression passed/);
  assert.equal(git('status', '--porcelain'), '');
});
