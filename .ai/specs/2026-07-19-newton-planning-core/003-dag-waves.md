---
task: 3
slug: dag-waves
requires: [2]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/scripts/lib/dag.ts
  - plugins/newton/scripts/plan-waves.ts
  - plugins/newton/tests/dag-waves.test.ts
---

# Task Three — DAG validation, wave computation, plan-waves CLI

Read `000-overview.md` first. Requires Task 2 (`plan.ts`, `types.ts`).

**Interfaces (produced):**

```ts
// lib/dag.ts
export interface DagTask { task: number; requires: number[] }
export class DagError extends Error {}
export function validateReferences(tasks: DagTask[]): void; // dup ids, unknown/self requires
export function findCycle(tasks: DagTask[]): number[] | null; // cycle path incl. repeat, else null
export function computeWaves(tasks: DagTask[]): number[][]; // layered topo sort, throws DagError

// plan-waves.ts (CLI: node plan-waves.ts <plan-dir> [--next])
export interface WavesReport { waves: number[][]; next: number[]; statuses: Record<string, string> }
export function buildWavesReport(dir: string): WavesReport;
export function main(argv: string[]): number; // 0 ok, 1 plan/dag error, 2 usage
```

`next` = task numbers with `status: pending` whose `requires` are all
`done` — this is what `newton:work` dispatches. CLI prints the report
as JSON to stdout; errors go to stderr with a non-zero exit code.

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/dag-waves.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeWaves, findCycle, validateReferences, DagError } from '../scripts/lib/dag.ts';
import { buildWavesReport } from '../scripts/plan-waves.ts';

const t = (task: number, requires: number[]) => ({ task, requires });

test('computeWaves layers independent tasks together', () => {
  const waves = computeWaves([t(1, []), t(2, [1]), t(4, [1]), t(3, [2]), t(5, [2, 4])]);
  assert.deepEqual(waves, [[1], [2, 4], [3, 5]]);
});

test('computeWaves of a single task is one wave', () => {
  assert.deepEqual(computeWaves([t(1, [])]), [[1]]);
});

test('computeWaves of empty input is no waves', () => {
  assert.deepEqual(computeWaves([]), []);
});

test('findCycle returns the cycle path and computeWaves throws on it', () => {
  const cyclic = [t(1, [3]), t(2, [1]), t(3, [2])];
  const cycle = findCycle(cyclic);
  assert.ok(cycle !== null);
  assert.equal(cycle[0], cycle[cycle.length - 1]);
  assert.throws(() => computeWaves(cyclic), /dependency cycle/);
});

test('findCycle returns null for a DAG', () => {
  assert.equal(findCycle([t(1, []), t(2, [1])]), null);
});

test('validateReferences rejects duplicates, unknown and self requires', () => {
  assert.throws(() => validateReferences([t(1, []), t(1, [])]), /duplicate task number 1/);
  assert.throws(() => validateReferences([t(1, [9])]), /requires unknown task 9/);
  assert.throws(() => validateReferences([t(1, [1])]), /requires itself/);
  assert.doesNotThrow(() => validateReferences([t(1, []), t(2, [1])]));
});

const OVERVIEW = '---\nplan: demo\ncreated: 2026-07-19\nstatus: ready\ntasks: 3\n---\n# Demo\n';
function taskFile(n: number, slug: string, requires: string, status: string): string {
  return `---\ntask: ${n}\nslug: ${slug}\nrequires: ${requires}\nstatus: ${status}\nfiles:\n  - f${n}.ts\n---\n# T\n`;
}

function writeDemoPlan(): string {
  const dir = mkdtempSync(join(tmpdir(), 'newton-waves-'));
  writeFileSync(join(dir, '000-overview.md'), OVERVIEW);
  writeFileSync(join(dir, '001-first.md'), taskFile(1, 'first', '[]', 'done'));
  writeFileSync(join(dir, '002-second.md'), taskFile(2, 'second', '[1]', 'pending'));
  writeFileSync(join(dir, '003-third.md'), taskFile(3, 'third', '[2]', 'pending'));
  return dir;
}

test('buildWavesReport reports waves, statuses and dispatchable next tasks', () => {
  const report = buildWavesReport(writeDemoPlan());
  assert.deepEqual(report.waves, [[1], [2], [3]]);
  assert.deepEqual(report.next, [2]); // 1 is done, 3 waits on 2
  assert.deepEqual(report.statuses, { '1': 'done', '2': 'pending', '3': 'pending' });
});

const CLI = new URL('../scripts/plan-waves.ts', import.meta.url).pathname;

test('CLI prints JSON report and exits 0', () => {
  const out = execFileSync(process.execPath, [CLI, writeDemoPlan()], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.deepEqual(parsed.next, [2]);
});

test('CLI --next prints only the next block', () => {
  const out = execFileSync(process.execPath, [CLI, writeDemoPlan(), '--next'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out), { next: [2] });
});

test('CLI exits 2 on usage errors and 1 on broken plans', () => {
  assert.throws(
    () => execFileSync(process.execPath, [CLI], { encoding: 'utf8', stdio: 'pipe' }),
    (e: unknown) => (e as { status: number }).status === 2,
  );
  assert.throws(
    () => execFileSync(process.execPath, [CLI, '/nonexistent/newton'], { encoding: 'utf8', stdio: 'pipe' }),
    (e: unknown) => (e as { status: number }).status === 1,
  );
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/dag-waves.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` for `../scripts/lib/dag.ts`.

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/dag.ts`**

```ts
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
```

- [ ] **Step 4: Implement `plugins/newton/scripts/plan-waves.ts`**

```ts
import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
import { computeWaves, DagError } from './lib/dag.ts';

export interface WavesReport {
  waves: number[][];
  next: number[];
  statuses: Record<string, string>;
}

export function buildWavesReport(dir: string): WavesReport {
  const plan = loadPlanDir(dir);
  const dag = plan.tasks.map((t) => ({ task: t.frontmatter.task, requires: t.frontmatter.requires }));
  const waves = computeWaves(dag);
  const done = new Set(
    plan.tasks.filter((t) => t.frontmatter.status === 'done').map((t) => t.frontmatter.task),
  );
  const next = plan.tasks
    .filter((t) => t.frontmatter.status === 'pending' && t.frontmatter.requires.every((r) => done.has(r)))
    .map((t) => t.frontmatter.task)
    .sort((a, b) => a - b);
  const statuses: Record<string, string> = {};
  for (const t of plan.tasks) statuses[String(t.frontmatter.task)] = t.frontmatter.status;
  return { waves, next, statuses };
}

export function main(argv: string[]): number {
  const [dir, ...rest] = argv;
  const nextOnly = rest.includes('--next');
  const unknown = rest.filter((a) => a !== '--next');
  if (dir === undefined || unknown.length > 0) {
    process.stderr.write('usage: plan-waves.ts <plan-dir> [--next]\n');
    return 2;
  }
  try {
    const report = buildWavesReport(dir);
    const payload = nextOnly ? { next: report.next } : report;
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return 0;
  } catch (e) {
    if (e instanceof PlanValidationError || e instanceof DagError) {
      process.stderr.write(`${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/dag-waves.test.ts`
Expected: PASS. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 6: Commit**

```bash
git add plugins/newton/scripts/lib/dag.ts plugins/newton/scripts/plan-waves.ts plugins/newton/tests/dag-waves.test.ts
git commit -m "$(cat <<'EOF'
feat: add DAG validation, wave computation and plan-waves CLI

Layered topological sort with loud cycle/reference errors; CLI emits
the dispatch report (waves, statuses, next runnable tasks) as JSON.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
