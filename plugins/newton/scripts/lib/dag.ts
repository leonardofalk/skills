export interface DagTask { task: number; requires: number[] }

export class DagError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DagError';
  }
}

export function validateReferences(tasks: DagTask[]): void {
  const seen = new Set<number>();
  for (const t of tasks) {
    if (seen.has(t.task)) throw new DagError(`duplicate task number ${t.task}`);
    seen.add(t.task);
  }
  for (const t of tasks) {
    for (const r of t.requires) {
      if (r === t.task) throw new DagError(`task ${t.task} requires itself`);
      if (!seen.has(r)) throw new DagError(`task ${t.task} requires unknown task ${r}`);
    }
  }
}

export function findCycle(tasks: DagTask[]): number[] | null {
  validateReferences(tasks);
  const byId = new Map(tasks.map((t) => [t.task, t]));
  const state = new Map<number, 'visiting' | 'done'>();
  const path: number[] = [];

  function visit(id: number): number[] | null {
    const s = state.get(id);
    if (s === 'done') return null;
    if (s === 'visiting') return [...path.slice(path.indexOf(id)), id];
    state.set(id, 'visiting');
    path.push(id);
    for (const r of byId.get(id)!.requires) {
      const found = visit(r);
      if (found !== null) return found;
    }
    path.pop();
    state.set(id, 'done');
    return null;
  }

  for (const t of tasks) {
    const found = visit(t.task);
    if (found !== null) return found;
  }
  return null;
}

export function computeWaves(tasks: DagTask[]): number[][] {
  const cycle = findCycle(tasks);
  if (cycle !== null) throw new DagError(`dependency cycle: ${cycle.join(' -> ')}`);
  const waves: number[][] = [];
  const placed = new Set<number>();
  let remaining = tasks;
  while (remaining.length > 0) {
    const wave = remaining.filter((t) => t.requires.every((r) => placed.has(r)));
    waves.push(wave.map((t) => t.task).sort((a, b) => a - b));
    for (const t of wave) placed.add(t.task);
    remaining = remaining.filter((t) => !placed.has(t.task));
  }
  return waves;
}
