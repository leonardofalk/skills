import { canonical, hash, requireThat, text, type Run } from './contracts.ts';
import { blockers } from './workflow.ts';

/** Only the owned Markdown block is replaced; text outside it is preserved verbatim. */
export function managedBody(current: string, id: string, content: string, expectedHash?: string): { body: string; hash: string; changed: boolean } {
  requireThat(/^[a-zA-Z0-9_-]+$/.test(id), 'invalid publication marker');
  const begin = `<!-- sdlc:${id}:start -->`;
  const end = `<!-- sdlc:${id}:end -->`;
  requireThat(!content.includes(begin) && !content.includes(end), 'content contains a reserved SDLC marker');
  const block = `${begin}\n${content}\n${end}`;
  const start = current.indexOf(begin);
  const finish = current.indexOf(end);
  requireThat((start === -1) === (finish === -1), 'incomplete SDLC block; reconcile human edits');
  if (start === -1) {
    requireThat(expectedHash === undefined, 'SDLC block was removed; reconcile human edits');
    return { body: `${current}${current ? '\n\n' : ''}${block}`, hash: hash(block), changed: true };
  }
  requireThat(finish > start && current.indexOf(begin, start + 1) === -1 && current.indexOf(end, finish + 1) === -1, 'ambiguous SDLC blocks');
  const previous = current.slice(start, finish + end.length);
  if (previous === block) return { body: current, hash: hash(block), changed: false };
  requireThat(expectedHash === hash(previous), 'SDLC block changed; reconcile human edits');
  return { body: current.slice(0, start) + block + current.slice(finish + end.length), hash: hash(block), changed: true };
}

export function preparePublication(original: Run, input: { id: string; kind: string; payload: unknown; sourceFingerprint: string }, now: string): { run: Run; action: 'publish' | 'reconcile' | 'skip'; marker: string } {
  requireThat(!original.pendingSource, 'reconcile changed context before publishing');
  requireThat(input.sourceFingerprint === original.source.fingerprint, 'stale Jira context');
  const id = text(input.id);
  requireThat(/^[a-zA-Z0-9_-]+$/.test(id), 'invalid operation id');
  requireThat(['jira-comment', 'jira-description', 'jira-transition'].includes(input.kind), 'unsupported publication kind');
  if (input.kind === 'jira-transition') {
    requireThat(blockers(original).length === 0, 'resolve blockers before changing workflow state');
    const target = (input.payload as { target?: string })?.target;
    const eligible = target === 'ready' ? ['planning', 'implementation'].includes(original.phase) || (original.mode === 'refine' && original.phase === 'completed')
      : target === 'inProgress' ? original.mode === 'develop' && ['implementation', 'verification', 'pull_request'].includes(original.phase)
      : target === 'inReview' ? original.phase === 'ready' && original.pr?.draft === false : false;
    requireThat(eligible, 'Jira transition lacks evidence or exceeds the activity scope');
  }
  const fingerprint = hash(canonical(input.payload));
  const marker = `sdlc:${original.issue}:${id}`;
  const existing = original.operations.find((op) => op.id === id);
  if (existing) {
    requireThat(existing.fingerprint === fingerprint && existing.kind === input.kind && existing.sourceFingerprint === input.sourceFingerprint, 'operation id reused for a different payload or context');
    return { run: original, action: existing.status === 'confirmed' ? 'skip' : 'reconcile', marker };
  }
  const run = structuredClone(original);
  run.operations.push({ id, kind: input.kind, fingerprint, payload: structuredClone(input.payload), sourceFingerprint: input.sourceFingerprint, status: 'pending' });
  run.revision += 1;
  run.history.push({ at: now, event: 'publication-prepared', detail: marker });
  return { run, action: 'publish', marker };
}

export function confirmPublication(original: Run, id: string, reference: string, now: string): Run {
  const run = structuredClone(original);
  const op = run.operations.find((entry) => entry.id === id);
  requireThat(op, 'unknown publication');
  requireThat(op.status === 'pending' || op.reference === reference, 'publication receipt conflicts');
  op.status = 'confirmed'; op.reference = text(reference, 'verified remote receipt');
  run.revision += 1;
  run.history.push({ at: now, event: 'publication-confirmed', detail: `${id}: ${reference}` });
  return run;
}
