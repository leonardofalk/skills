import { readFileSync } from 'node:fs';
import type { Runner } from '../scripts/lib/process.ts';
import { HEAD } from './fixtures.ts';

export function fakeGitHub() {
  const state = {
    branch: 'feature/team-1', head: HEAD, dirty: '', remote: 'https://github.com/team/service.git',
    repository: 'team/service', defaultBranch: 'main', prs: [] as any[],
    checks: [{ __typename: 'CheckRun', name: 'tests', status: 'COMPLETED', conclusion: 'SUCCESS' }] as any[],
    commands: [] as { command: string; args: string[] }[], body: '', creationTimeout: false,
    observedHead: HEAD, fail: '' as string,
  };
  const runner: Runner = (command, args) => {
    state.commands.push({ command, args });
    const key = [command, ...args.slice(0, 2)].join(' ');
    if (key === state.fail) return { status: 1, stdout: '', stderr: 'simulated failure' };
    let value: unknown = '';
    if (command === 'git') {
      if (args[0] === 'remote') value = state.remote;
      if (args[0] === 'branch') value = state.branch;
      if (args[0] === 'status') value = state.dirty;
      if (args[0] === 'rev-parse') value = state.head;
      if (args[0] === 'switch') state.branch = args[2]!;
      if (args[0] === 'push' && state.prs.length) state.prs[0].headRefOid = state.head;
    } else if (command === 'gh') {
      if (args[0] === 'repo') value = { nameWithOwner: state.repository, defaultBranchRef: { name: state.defaultBranch } };
      if (args[1] === 'list') value = state.prs;
      if (args[1] === 'create') {
        state.body = readFileSync(args[args.indexOf('--body-file') + 1]!, 'utf8');
        state.prs = [{ number: 12, url: 'https://github.com/team/service/pull/12', state: 'OPEN', headRefOid: state.head, isDraft: true, headRepositoryOwner: { login: 'team' } }];
        if (state.creationTimeout) return { status: 1, stdout: '', stderr: 'connection lost after create' };
      }
      if (args[1] === 'ready') state.prs[0].isDraft = args.includes('--undo');
      if (args[0] === 'pr' && args[1] === 'view') value = args.includes('statusCheckRollup') ? { statusCheckRollup: state.checks } : { ...state.prs[0], headRefOid: state.observedHead };
    } else value = 'checks passed';
    return { status: 0, stdout: typeof value === 'string' ? value : JSON.stringify(value), stderr: '' };
  };
  return { state, runner };
}
