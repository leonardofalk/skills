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
