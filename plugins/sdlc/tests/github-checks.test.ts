import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeRevision, ensurePullRequest, preflight, prepareBranch } from '../scripts/lib/github.ts';
import { runChecks } from '../scripts/lib/checks.ts';
import { processRunner, output } from '../scripts/lib/process.ts';
import { Store } from '../scripts/lib/store.ts';
import { HEAD, NEXT_HEAD, NOW, initial, implementation, verified, profile, tempProject, step } from './fixtures.ts';
import { fakeGitHub } from './fake-github.ts';

test('GitHub preflight pins authentication, origin and repository, including Enterprise SSH forms', () => {
  const { state, runner } = fakeGitHub();
  assert.deepEqual(preflight(profile(), '.', runner), { defaultBranch: 'main' });
  state.remote = 'git@github.com:team/service.git'; preflight(profile(), '.', runner);
  state.remote = 'ssh://git@github.com/team/service.git'; preflight(profile(), '.', runner);
  state.remote = 'https://github.com/other/service.git'; assert.throws(() => preflight(profile(), '.', runner), /origin differs/);
  state.remote = 'https://github.com/team/service.git'; state.repository = 'other/service';
  assert.throws(() => preflight(profile(), '.', runner), /repository mismatch/);
  state.repository = 'team/service'; state.fail = 'gh auth status';
  assert.throws(() => preflight(profile(), '.', runner), /simulated failure/);
});

test('branch creation does not reset an existing branch or touch unrelated dirty work', () => {
  const { state, runner } = fakeGitHub();
  prepareBranch(profile(), initial(), '.', runner);
  assert.equal(state.commands.some((c) => c.args[0] === 'switch'), false);
  state.branch = 'main'; prepareBranch(profile(), initial(), '.', runner);
  assert.equal(state.branch, 'feature/team-1');
  assert.ok(state.commands.some((c) => c.command === 'git' && c.args.join(' ') === 'switch -c feature/team-1 origin/main'));
  state.dirty = ' M someone-elses-work.ts';
  assert.throws(() => prepareBranch(profile(), initial(), '.', runner), /clean/);
  assert.throws(() => codeRevision(initial(), '.', runner), /commit/);
  assert.throws(() => prepareBranch(profile(), initial('refine'), '.', runner), /development/);
  state.branch = 'main'; assert.throws(() => codeRevision(initial(), '.', runner), /branch/);
});

test('PR creation uses literal body files, reuses the same PR and promotes only after evidence', () => {
  const { state, runner } = fakeGitHub();
  const body = 'Literal `code` and $(no-shell-execution)\n\nAcceptance evidence';
  const result = ensurePullRequest(profile(), verified(), '.', 'Refund', body, runner);
  assert.equal(result.draft, false); assert.equal(result.head, HEAD); assert.equal(state.body, body);
  const create = state.commands.find((c) => c.args[1] === 'create')!;
  assert.ok(create.args.includes('--draft'));
  assert.equal(existsSync(create.args[create.args.indexOf('--body-file') + 1]!), false, 'temporary body removed');
  ensurePullRequest(profile(), verified(), '.', 'Refund', body, runner);
  assert.equal(state.commands.filter((c) => c.args[1] === 'create').length, 1);
  assert.equal(state.commands.some((c) => c.args.includes('merge')), false);
});

test('lost PR creation response is reconciled without another creation', () => {
  const { state, runner } = fakeGitHub(); state.creationTimeout = true;
  assert.throws(() => ensurePullRequest(profile(), verified(), '.', 'Refund', 'Body', runner), /connection lost/);
  state.creationTimeout = false;
  const pr = ensurePullRequest(profile(), verified(), '.', 'Refund', 'Body', runner);
  assert.equal(pr.number, 12);
  assert.equal(state.commands.filter((c) => c.args[1] === 'create').length, 1);
});

test('pending, missing or failed CI keeps PR draft; a regressed ready PR returns to draft', () => {
  const { state, runner } = fakeGitHub();
  ensurePullRequest(profile(), verified(), '.', 'Refund', 'Body', runner);
  for (const checks of [[], [{ __typename: 'CheckRun', status: 'IN_PROGRESS', conclusion: null }], [{ __typename: 'StatusContext', state: 'FAILURE' }]]) {
    state.checks = checks;
    assert.equal(ensurePullRequest(profile(), verified(), '.', 'Refund', 'Body', runner).draft, true);
  }
  state.checks = [{ __typename: 'StatusContext', context: 'tests', state: 'SUCCESS' }];
  assert.equal(ensurePullRequest(profile(), verified(), '.', 'Refund', 'Body', runner).draft, false);
  state.checks = [];
  assert.equal(ensurePullRequest({ ...profile(), requireCi: false }, verified(), '.', 'Refund', 'Body', runner).draft, false);
  state.checks = [{ __typename: 'CheckRun', name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' }];
  const unverified = { ...verified(), evidence: [] };
  assert.equal(ensurePullRequest(profile(), unverified, '.', 'Refund', 'Body', runner).draft, true);
});

test('an unrelated successful CI job cannot substitute for a missing required job', () => {
  const { state, runner } = fakeGitHub();
  state.checks = [{ __typename: 'CheckRun', name: 'documentation', status: 'COMPLETED', conclusion: 'SUCCESS' }];
  assert.equal(ensurePullRequest(profile(), verified(), '.', 'Refund', 'Body', runner).draft, true);
});

test('ambiguous, closed, foreign and concurrently changed PRs are not treated as successful delivery', () => {
  const { state, runner } = fakeGitHub();
  assert.throws(() => ensurePullRequest(profile(), initial('refine'), '.', 'x', 'x', runner), /scope/);
  assert.throws(() => ensurePullRequest(profile(), { ...verified(), blocker: 'decision' }, '.', 'x', 'x', runner), /blockers/);
  state.head = NEXT_HEAD;
  assert.throws(() => ensurePullRequest(profile(), verified(), '.', 'x', 'x', runner), /code changed/);
  state.head = HEAD;
  ensurePullRequest(profile(), verified(), '.', 'Refund', 'Body', runner);
  const saved = structuredClone(state.prs[0]);
  state.prs.push(saved); assert.throws(() => ensurePullRequest(profile(), verified(), '.', 'x', 'x', runner), /multiple/);
  state.prs = [{ ...saved, state: 'MERGED' }]; assert.throws(() => ensurePullRequest(profile(), verified(), '.', 'x', 'x', runner), /closed or merged/);
  state.prs = [{ ...saved, headRepositoryOwner: { login: 'outsider' } }]; assert.throws(() => ensurePullRequest(profile(), verified(), '.', 'x', 'x', runner), /another owner/);
  state.prs = [saved]; state.observedHead = NEXT_HEAD;
  assert.throws(() => ensurePullRequest(profile(), verified(), '.', 'x', 'x', runner), /changed during/);
});

test('checks execute configured argument arrays and persist pass/fail evidence against the captured HEAD', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const store = new Store(root); const { runner } = fakeGitHub();
  const run = step(implementation(), { type: 'head', branch: 'feature/team-1', head: HEAD });
  const checked = runChecks(run, profile(), { test: ['AC-1'] }, store, runner, NOW);
  assert.equal(checked.evidence.at(-1)?.outcome, 'passed');
  assert.equal(readFileSync(join(root, checked.evidence.at(-1)!.reference), 'utf8').trim(), 'checks passed');
  const failed = runChecks(run, profile(), {}, store, (command, args, cwd) => command === 'node' ? { status: 1, stdout: '', stderr: 'regression' } : runner(command, args, cwd), NOW);
  assert.equal(failed.evidence.at(-1)?.outcome, 'failed');
  assert.deepEqual(failed.evidence.at(-1)?.criteria, []);
  assert.equal(readdirSync(join(root, '.sdlc/local/evidence/TEAM-1')).length, 2);
  assert.throws(() => runChecks(initial('refine'), profile(), {}, store, runner, NOW), /scope/);
  assert.throws(() => runChecks({ ...run, blocker: 'decision' }, profile(), {}, store, runner, NOW), /blockers/);
  assert.throws(() => runChecks(run, profile(), { missing: ['AC-1'] }, store, runner, NOW), /mapping/);
  assert.throws(() => runChecks({ ...run, head: NEXT_HEAD }, profile(), {}, store, runner, NOW), /capture/);
});

test('checks that alter HEAD do not produce trusted results', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const { runner, state } = fakeGitHub();
  const run = step(implementation(), { type: 'head', branch: 'feature/team-1', head: HEAD });
  assert.throws(() => runChecks(run, profile(), {}, new Store(root), (cmd, args, cwd) => {
    const result = runner(cmd, args, cwd); if (cmd === 'node') state.head = NEXT_HEAD; return result;
  }, NOW), /changed the code/);
});

test('process runner does not invoke a shell, reports failures and missing executables', (t) => {
  const { root, cleanup } = tempProject(); t.after(cleanup);
  const literal = '$(touch unwanted) `echo surprise`';
  const result = processRunner(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', literal], root);
  assert.equal(result.stdout, literal); assert.equal(result.status, 0);
  assert.equal(existsSync(join(root, 'unwanted')), false);
  assert.equal(processRunner(process.execPath, ['-e', 'process.exit(2)'], root).status, 2);
  assert.equal(processRunner('sdlc-command-that-does-not-exist', [], root).status, 1);
  assert.throws(() => output(() => ({ status: 7, stdout: '', stderr: '' }), 'tool', [], root), /exit 7/);
});
