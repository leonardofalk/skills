import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../scripts/lib/store.ts';
import { canonical, hash, parseProfile, parseRun, snapshot, strings, text } from '../scripts/lib/contracts.ts';
import { initial, profile, source, tempProject, step, refined } from './fixtures.ts';

test('profiles and source snapshots are validated, canonical and detached from caller mutation', () => {
  const p = profile(); const parsed = parseProfile(p);
  p.team = 'changed'; assert.notEqual(parsed.team, p.team);
  assert.equal(canonical({ b: [2, 1], a: null }), canonical({ a: null, b: [2, 1] }));
  assert.equal(snapshot(source({ a: 1, b: 2 }), parsed).fingerprint, snapshot(source({ b: 2, a: 1 }), parsed).fingerprint);
  assert.throws(() => canonical(undefined));
  assert.throws(() => text(' '));
  assert.throws(() => strings(['x', 'x'], 'values'));
  assert.throws(() => strings('x', 'values'));
});

test('invalid external configuration and snapshots cannot enter state', () => {
  for (const mutate of [
    (p: any) => p.schemaVersion = 2, (p: any) => p.repository = '--repo',
    (p: any) => p.githubHost = 'https://github.com', (p: any) => p.requireCi = null,
    (p: any) => p.jira.projectKey = '../x', (p: any) => p.jira.baseUrl = 'http://jira.example.com',
    (p: any) => p.jira.baseUrl = 'https://secret:password@jira.example.com',
    (p: any) => p.jira.tools = {}, (p: any) => p.jira.states.done = '',
    (p: any) => p.roles.qa = null, (p: any) => p.gates.ready = [],
    (p: any) => p.checks = [], (p: any) => p.checks[0].args = [1],
    (p: any) => p.checks.push(p.checks[0]),
  ]) { const p = profile(); mutate(p); assert.throws(() => parseProfile(p)); }
  assert.throws(() => parseProfile([]));
  for (const overrides of [{ issue: '../x' }, { issue: 'OTHER-1' }, { url: 'https://other.example/browse/TEAM-1' }, { updatedAt: 'yesterday' }, { content: null }]) {
    assert.throws(() => snapshot({ ...source(), ...overrides }, profile()));
  }
  assert.deepEqual(parseRun(initial()), initial());
  for (const overrides of [{ schemaVersion: 2 }, { revision: -1 }, { mode: 'x' }, { phase: 'done' }, { evidence: null }, { mode: 'refine', phase: 'implementation' }]) assert.throws(() => parseRun({ ...initial(), ...overrides }));
  assert.equal(parseRun(initial('learn')).mode, 'learn');
});

test('configuration preserves ignore rules and requires an exact profile fingerprint for updates', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const store = new Store(root);
  writeFileSync(join(root, '.gitignore'), 'node_modules/');
  store.configure(profile());
  assert.equal(readFileSync(join(root, '.gitignore'), 'utf8'), 'node_modules/\n/.sdlc/local/\n');
  assert.throws(() => store.configure(profile()), /exists or changed/);
  store.configure({ ...profile(), team: 'New name' }, hash(canonical(profile())));
  assert.equal(store.profile().team, 'New name');
  assert.equal(readFileSync(join(root, '.gitignore'), 'utf8').match(/sdlc\/local/g)?.length, 1);
});

test('status reads do not create files; leases and revisions prevent concurrent writes', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const store = new Store(root);
  assert.throws(() => store.run('TEAM-1'));
  assert.equal(existsSync(join(root, '.sdlc')), false);
  store.configure(profile());
  const created = store.create(initial(), 'session-a');
  assert.throws(() => store.create(initial(), 'session-b'), /run exists/);
  assert.throws(() => store.claim('TEAM-1', 'session-b'), /active writer/);
  assert.throws(() => store.update('TEAM-1', 1, created.lease, (r) => r), /run changed/);
  assert.throws(() => store.update('TEAM-1', 0, 'wrong', (r) => r), /lease/);
  assert.throws(() => store.update('TEAM-1', 0, created.lease, (r) => r), /invalid run update/);
  const updated = store.update('TEAM-1', 0, created.lease, (r) => step(r, { type: 'advance' }));
  assert.equal(store.run('TEAM-1').revision, updated.revision);
  assert.throws(() => store.release('TEAM-1', 'wrong'), /lease/);
  store.release('TEAM-1', created.lease);
  const resumed = store.claim('TEAM-1', 'session-b');
  assert.notEqual(resumed.lease, created.lease);
  store.release('TEAM-1', resumed.lease);
});

test('new activities archive completed refinement and never upgrade an unfinished scope', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const store = new Store(root);
  const old = step(refined('refine'), { type: 'advance' });
  const { lease } = store.create(old, 'first'); store.release(old.issue, lease);
  assert.throws(() => store.restart(initial(), 999, 'second'), /changed/);
  const next = store.restart(initial(), old.revision, 'second');
  assert.equal(next.run.mode, 'develop'); assert.equal(next.run.revision, old.revision + 1);
  store.release(next.run.issue, next.lease);
  assert.throws(() => store.restart(initial(), next.run.revision, 'third'), /finish or resume/);
});

test('process locks are released on failure, reject concurrent access and unsafe paths', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const store = new Store(root);
  assert.throws(() => store.locked('test', () => store.locked('test', () => true)), /another process/);
  assert.equal(store.locked('test', () => 'ok'), 'ok');
  assert.throws(() => store.locked('../x', () => 0), /invalid lock/);
  for (const path of ['../outside', '/tmp/outside', 'C:\\outside', '.']) assert.throws(() => store.path(path));
  symlinkSync('/nonexistent/sdlc-test-target', join(root, 'dangling'));
  assert.throws(() => store.path('dangling/file'), /symlink/);
  mkdirSync(join(root, 'regular'));
  writeFileSync(join(root, 'regular', 'blocked'), 'not a directory');
  assert.throws(() => store.write('regular/blocked/file.json', {}));
});
