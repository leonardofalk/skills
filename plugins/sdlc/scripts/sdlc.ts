import { readFileSync } from 'node:fs';
import { canonical, hash, object, requireThat, snapshot, text, type Run } from './lib/contracts.ts';
import { Store } from './lib/store.ts';
import { startRun, applyEvent, blockers, verificationProblems } from './lib/workflow.ts';
import { confirmPublication, managedBody, preparePublication } from './lib/publications.ts';
import { codeRevision, ensurePullRequest, preflight, prepareBranch } from './lib/github.ts';
import { processRunner, type Runner } from './lib/process.ts';
import { runChecks } from './lib/checks.ts';

/** JSON files, not inline shell JSON. No Jira HTTP client: the active host owns MCP calls. */
export function execute(command: string, root: string, input: unknown, runner: Runner = processRunner, now = new Date().toISOString()): unknown {
  const data = object(input);
  const store = new Store(root);
  if (command === 'configure') return { profile: store.configure(data.profile, data.expectedHash) };
  if (command === 'managed-body') {
    requireThat(typeof data.current === 'string', 'current body must be a string');
    return managedBody(data.current, text(data.id), text(data.content), data.expectedHash);
  }
  const profile = store.profile();
  if (command === 'doctor') return { ...preflight(profile, store.root, runner), profileHash: hash(canonical(profile)), jiraTools: profile.jira.tools, jiraVerified: false, note: 'Verify the named Jira tools with a real MCP read in the host.' };
  if (command === 'start' || command === 'restart') {
    const run = startRun(profile, snapshot(data.source, profile), data.mode, now);
    return command === 'start' ? store.create(run, text(data.owner)) : store.restart(run, data.revision, text(data.owner));
  }
  const issue = text(data.issue, 'issue');
  if (command === 'status') {
    const run = store.run(issue);
    return { run, blockers: blockers(run), verificationProblems: run.mode === 'develop' ? verificationProblems(run, profile) : [], profileChanged: run.profileHash !== hash(canonical(profile)) };
  }
  if (command === 'claim') return store.claim(issue, text(data.owner));
  if (command === 'release') { store.release(issue, text(data.lease)); return { released: true }; }
  requireThat(['event', 'observe', 'capture-head', 'branch', 'checks', 'pr', 'prepare-publication', 'confirm-publication'].includes(command), `unknown command ${command}`);
  let extra: unknown;
  const run = store.update(issue, data.revision, data.lease, (current): Run => {
    requireThat(current.profileHash === hash(canonical(profile)), 'profile changed; reconcile the configuration before writing');
    if (command === 'checks' || command === 'pr' || (command === 'event' && data.event?.type === 'advance')) {
      for (const artifact of Object.values(current.artifacts)) {
        requireThat(hash(store.read(artifact.path)) === artifact.hash, 'artifact changed; record it again and revalidate before advancing');
      }
    }
    if (command === 'event') {
      const event = object(data.event);
      requireThat(!['head', 'pr', 'observe'].includes(event.type), 'use the observation command, not a fabricated event');
      if (event.type === 'evidence') requireThat(object(event.evidence).kind !== 'check', 'check evidence must come from the checks command');
      if (event.type === 'artifact') event.hash = hash(store.read(text(event.path)));
      return applyEvent(current, profile, event, now);
    }
    if (command === 'observe') return applyEvent(current, profile, { type: 'observe', source: snapshot(data.source, profile) }, now);
    if (command === 'capture-head') return applyEvent(current, profile, { type: 'head', head: codeRevision(current, store.root, runner), branch: current.branch }, now);
    if (command === 'checks') return runChecks(current, profile, object(data.links ?? {}), store, runner, now);
    if (command === 'pr') {
      const pr = ensurePullRequest(profile, current, store.root, text(data.title), store.read(text(data.bodyFile)), runner);
      return applyEvent(current, profile, { type: 'pr', pr }, now);
    }
    if (command === 'branch') {
      prepareBranch(profile, current, store.root, runner);
      return { ...current, revision: current.revision + 1, history: [...current.history, { at: now, event: 'branch', detail: current.branch }] };
    }
    if (command === 'confirm-publication') return confirmPublication(current, text(data.id), text(data.reference), now);
    const prepared = preparePublication(current, data as never, now);
    extra = { action: prepared.action, marker: prepared.marker };
    // A replay is a read of the journal; advance the local revision to preserve optimistic concurrency.
    return prepared.run === current ? { ...current, revision: current.revision + 1 } : prepared.run;
  });
  return { run, ...(extra as object) };
}

export function main(argv: string[], runner: Runner = processRunner): number {
  try {
    requireThat(argv.length === 3, 'usage: node sdlc.ts <command> <project-root> <request.json>');
    const result = execute(argv[0]!, argv[1]!, JSON.parse(readFileSync(argv[2]!, 'utf8')), runner);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
