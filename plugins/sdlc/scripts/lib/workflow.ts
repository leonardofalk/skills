import { hash, canonical, requireThat, text, strings, object, type Profile, type Run, type Snapshot, type Mode, type Evidence } from './contracts.ts';

export function startRun(profile: Profile, source: Snapshot, mode: Mode, now: string): Run {
  requireThat(['refine', 'develop', 'learn'].includes(mode), 'invalid mode');
  return {
    schemaVersion: 1, revision: 0, issue: source.issue, repository: profile.repository,
    profileHash: hash(canonical(profile)), mode, phase: 'context', source, pendingSource: null,
    branch: `feature/${source.issue.toLowerCase()}`, head: null, criteria: [], decisions: [], artifacts: {},
    evidence: [], failures: {}, blocker: null, pr: null, operations: [],
    history: [{ at: now, event: 'start', detail: mode }],
  };
}

export function blockers(run: Run): string[] {
  return [
    ...(run.pendingSource ? ['Jira context changed; reconcile before advancing'] : []),
    ...(run.blocker ? [run.blocker] : []),
    ...run.decisions.filter((d) => d.critical && !d.answer).map((d) => d.question),
  ];
}

function gateSatisfied(run: Run, gate: string, head: string | null): boolean {
  return run.evidence.some((e) => e.kind === 'gate' && e.id === gate && e.outcome === 'passed' && e.head === head);
}

export function verificationProblems(run: Run, profile: Profile): string[] {
  const problems = blockers(run);
  if (!run.head) problems.push('No captured code revision');
  const current = run.evidence.filter((e) => e.head === run.head);
  for (const check of profile.checks) {
    if (!current.some((e) => e.kind === 'check' && e.id === check.id && e.outcome === 'passed')) problems.push(`Check pending or failed: ${check.id}`);
  }
  for (const criterion of run.criteria) {
    if (!current.some((e) => ['check', 'acceptance'].includes(e.kind) && e.outcome === 'passed' && e.criteria.includes(criterion))) problems.push(`Acceptance evidence missing: ${criterion}`);
  }
  if (!run.criteria.length) problems.push('No acceptance criteria');
  if (!current.some((e) => e.kind === 'review' && e.outcome === 'passed')) problems.push('Code review missing');
  if (current.some((e) => e.outcome !== 'passed' && e.kind !== 'gate')) problems.push('Unresolved verification evidence');
  for (const gate of profile.gates.review) if (!gateSatisfied(run, `review/${gate}`, run.head)) problems.push(`Review gate missing: ${gate}`);
  return problems;
}

/** Pure transitions. The host supplies human decisions/MCP observations; scripts supply Git/check evidence. */
export function applyEvent(original: Run, profile: Profile, raw: unknown, now: string): Run {
  const event = object(raw);
  const type = text(event.type);
  requireThat(original.profileHash === hash(canonical(profile)), 'profile changed; restore it or start a separately reviewed run');
  const run = structuredClone(original);
  switch (type) {
    case 'criteria': {
      requireThat(['context', 'refinement', 'planning'].includes(run.phase), 'reconcile before changing acceptance criteria during implementation');
      run.criteria = strings(event.values, 'criteria');
      run.evidence = [];
      if (run.phase === 'planning') run.phase = 'refinement';
      break;
    }
    case 'decision': {
      const decision = object(event.decision);
      const id = text(decision.id);
      text(decision.question);
      requireThat(typeof decision.critical === 'boolean', 'decision.critical must be boolean');
      const previous = run.decisions.find((d) => d.id === id);
      requireThat(!previous?.critical || decision.critical, 'cannot downgrade a critical decision');
      if (decision.answer !== undefined) {
        text(decision.answer); text(decision.actor); text(decision.reference);
        requireThat(!decision.critical || decision.actor !== 'agent', 'critical decisions require a human actor');
      }
      if (decision.critical && !['context', 'refinement', 'completed'].includes(run.phase)
        && canonical(previous ?? null) !== canonical(decision)) {
        run.phase = 'refinement'; run.evidence = [];
        delete run.artifacts.brief; delete run.artifacts.plan;
      }
      run.decisions = [...run.decisions.filter((d) => d.id !== id), decision as Run['decisions'][number]];
      break;
    }
    case 'artifact': {
      requireThat(['brief', 'plan', 'learning', 'release'].includes(event.kind), 'invalid artifact kind');
      requireThat(event.kind === 'plan' ? run.mode === 'develop'
        : ['learning', 'release'].includes(event.kind) ? run.mode === 'learn' : run.mode !== 'learn', 'artifact exceeds activity scope');
      const path = text(event.path);
      requireThat(path.startsWith(`.sdlc/work/${run.issue}/`) && !path.includes('..') && !path.includes('\\'), 'artifact must be inside the demand directory');
      requireThat(/^[a-f0-9]{64}$/.test(text(event.hash)), 'invalid artifact hash');
      const previous = run.artifacts[event.kind];
      if (previous && previous.hash !== event.hash && run.mode !== 'learn') {
        if (event.kind === 'brief') {
          run.phase = 'refinement'; run.criteria = []; run.evidence = []; delete run.artifacts.plan;
        } else if (event.kind === 'plan') {
          run.phase = 'planning'; run.evidence = run.evidence.filter((e) => e.head === null);
        }
      }
      run.artifacts[event.kind] = { path, hash: event.hash };
      break;
    }
    case 'observe': {
      const source = event.source as Snapshot;
      requireThat(source.issue === run.issue, 'cannot change issue');
      if (source.fingerprint !== run.source.fingerprint) run.pendingSource = source;
      else { run.source = source; run.pendingSource = null; }
      break;
    }
    case 'reconcile': {
      requireThat(run.pendingSource, 'no context change to reconcile');
      text(event.reason, 'reconciliation reason');
      run.source = run.pendingSource; run.pendingSource = null; run.phase = 'context';
      run.criteria = []; run.evidence = []; run.artifacts = {};
      // Preserve decisions for audit, but require critical answers to be reconfirmed against the new context.
      run.decisions = run.decisions.map((d) => ({ id: d.id, question: d.question, critical: d.critical }));
      break;
    }
    case 'head': {
      requireThat(run.mode === 'develop' && ['implementation', 'verification', 'pull_request', 'ready'].includes(run.phase), 'code capture requires development scope');
      requireThat(event.branch === run.branch, 'wrong feature branch');
      requireThat(/^[a-f0-9]{40,64}$/.test(text(event.head)), 'invalid Git revision');
      if (run.head !== event.head) { run.evidence = run.evidence.filter((e) => e.head === null); run.phase = 'implementation'; }
      run.head = event.head;
      break;
    }
    case 'evidence': {
      const e = object(event.evidence);
      text(e.id); text(e.reference); text(e.summary);
      requireThat(['check', 'acceptance', 'review', 'gate'].includes(e.kind), 'invalid evidence kind');
      requireThat(['passed', 'failed', 'pending'].includes(e.outcome), 'invalid evidence outcome');
      strings(e.criteria, 'evidence criteria', false);
      requireThat(e.criteria.every((id: string) => run.criteria.includes(id)), 'unknown acceptance criterion');
      requireThat(e.head === null || (run.head && e.head === run.head), 'evidence is for another revision');
      requireThat(e.kind === 'gate' || e.head !== null, 'code evidence needs a revision');
      if (e.kind === 'gate') {
        const ready = profile.gates.ready.map((g) => `ready/${g}`);
        const review = profile.gates.review.map((g) => `review/${g}`);
        requireThat(ready.includes(e.id) || review.includes(e.id), 'unknown gate');
        requireThat(ready.includes(e.id) ? e.head === null : e.head !== null, 'gate revision mismatch');
        if (ready.includes(e.id) && e.outcome !== 'passed' && run.phase !== 'context') run.phase = 'refinement';
      }
      run.evidence = [...run.evidence.filter((old) => !(old.id === e.id && old.kind === e.kind)), e as Evidence];
      if (e.outcome !== 'passed' && ['pull_request', 'ready'].includes(run.phase)) run.phase = 'verification';
      break;
    }
    case 'block': run.blocker = text(event.reason); break;
    case 'unblock': text(event.reason); run.blocker = null; break;
    case 'retry': {
      const id = text(event.failureId);
      requireThat(run.mode === 'develop', 'retry requires development scope');
      const attempts = run.failures[id] ?? 0;
      requireThat(attempts < 2, `correction limit reached for ${id}`);
      run.failures[id] = attempts + 1;
      break;
    }
    case 'pr': {
      requireThat(run.mode === 'develop' && ['verification', 'pull_request', 'ready'].includes(run.phase), 'PR requires development verification');
      const pr = object(event.pr);
      requireThat(Number.isInteger(pr.number) && pr.number > 0 && typeof pr.draft === 'boolean', 'invalid PR');
      requireThat(pr.head === run.head, 'PR revision differs from verified code');
      requireThat(new URL(text(pr.url)).hostname === profile.githubHost, 'PR belongs to another GitHub host');
      if (!pr.draft) requireThat(verificationProblems(run, profile).length === 0, 'cannot record a ready PR without verification');
      run.pr = pr as Run['pr'];
      break;
    }
    case 'advance': {
      requireThat(blockers(run).length === 0, blockers(run).join('; '));
      switch (run.phase) {
        case 'context':
          if (run.mode === 'learn') { requireThat(run.artifacts.learning, 'learning artifact required'); run.phase = 'completed'; }
          else run.phase = 'refinement';
          break;
        case 'refinement':
          requireThat(run.artifacts.brief && run.criteria.length, 'brief and acceptance criteria required');
          for (const gate of profile.gates.ready) requireThat(gateSatisfied(run, `ready/${gate}`, null), `readiness gate missing: ${gate}`);
          run.phase = run.mode === 'refine' ? 'completed' : 'planning'; break;
        case 'planning': requireThat(run.artifacts.plan, 'plan artifact required'); run.phase = 'implementation'; break;
        case 'implementation': requireThat(run.head, 'capture committed code before verification'); run.phase = 'verification'; break;
        case 'verification': {
          const problems = verificationProblems(run, profile);
          requireThat(problems.length === 0, problems.join('; ')); run.phase = 'pull_request'; break;
        }
        case 'pull_request': requireThat(run.pr && !run.pr.draft && run.pr.head === run.head, 'ready PR required'); run.phase = 'ready'; break;
        default: throw new Error('sdlc: this activity has already finished');
      }
      break;
    }
    default: throw new Error(`sdlc: unknown event ${type}`);
  }
  run.revision += 1;
  run.history.push({ at: now, event: type, detail: canonical(event) });
  return run;
}
