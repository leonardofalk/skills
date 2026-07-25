import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlanDir } from '../scripts/lib/plan.ts';
import { transitionTask, transitionOverview, transitiveDependents, StatusError } from '../scripts/lib/status.ts';

function planWith(statuses: { t1: string; t2: string; t3: string; t4: string }, overview = 'in_progress'): string {
  const dir = mkdtempSync(join(tmpdir(), 'newton-status-'));
  writeFileSync(join(dir, '000-overview.md'),
    `---\nplan: demo\ncreated: 2026-07-19\nstatus: ${overview}\ntasks: 4\n---\n# D\n`);
  const write = (n: number, slug: string, req: string, status: string) =>
    writeFileSync(join(dir, `00${n}-${slug}.md`),
      `---\ntask: ${n}\nslug: ${slug}\nrequires: ${req}\nstatus: ${status}\nfiles:\n  - f${n}.ts\n---\n# T\n`);
  write(1, 'one', '[]', statuses.t1);
  write(2, 'two', '[1]', statuses.t2);
  write(3, 'three', '[2]', statuses.t3);
  write(4, 'four', '[]', statuses.t4);
  return dir;
}

test('transitiveDependents follows the requires graph', () => {
  const dir = planWith({ t1: 'in_progress', t2: 'pending', t3: 'pending', t4: 'pending' });
  assert.deepEqual(transitiveDependents(loadPlanDir(dir), 1), [2, 3]);
  assert.deepEqual(transitiveDependents(loadPlanDir(dir), 4), []);
});

test('transitionTask returns a single update for a legal step', () => {
  const dir = planWith({ t1: 'pending', t2: 'pending', t3: 'pending', t4: 'pending' });
  const updates = transitionTask(loadPlanDir(dir), 1, 'in_progress');
  assert.equal(updates.length, 1);
  assert.equal(updates[0].file, '001-one.md');
  assert.match(updates[0].content, /status: in_progress/);
});

test('failing a task cascades blocked onto pending transitive dependents only', () => {
  const dir = planWith({ t1: 'in_progress', t2: 'pending', t3: 'pending', t4: 'pending' });
  const updates = transitionTask(loadPlanDir(dir), 1, 'failed');
  assert.deepEqual(updates.map((u) => u.file).sort(), ['001-one.md', '002-two.md', '003-three.md']);
  const t2 = updates.find((u) => u.file === '002-two.md');
  assert.match(t2!.content, /status: blocked/);
});

test('rejects illegal task transitions with the allowed set', () => {
  const dir = planWith({ t1: 'pending', t2: 'pending', t3: 'pending', t4: 'done' });
  assert.throws(() => transitionTask(loadPlanDir(dir), 1, 'done'), /pending -> done/);
  assert.throws(() => transitionTask(loadPlanDir(dir), 4, 'failed'), /allowed: none/);
  assert.throws(() => transitionTask(loadPlanDir(dir), 9, 'done'), /no task 9/);
});

test('blocked and failed tasks can be reset to pending for retry', () => {
  const dir = planWith({ t1: 'failed', t2: 'blocked', t3: 'pending', t4: 'pending' });
  assert.equal(transitionTask(loadPlanDir(dir), 1, 'pending').length, 1);
  assert.equal(transitionTask(loadPlanDir(dir), 2, 'pending').length, 1);
});

test('overview transitions step one status at a time', () => {
  const dir = planWith({ t1: 'pending', t2: 'pending', t3: 'pending', t4: 'pending' }, 'draft');
  const update = transitionOverview(loadPlanDir(dir), 'approved');
  assert.match(update.content, /status: approved/);
  assert.throws(() => transitionOverview(loadPlanDir(dir), 'done'), StatusError);
});

const CLI = new URL('../scripts/plan-status.ts', import.meta.url).pathname;

test('CLI writes task updates and prints them', () => {
  const dir = planWith({ t1: 'in_progress', t2: 'pending', t3: 'pending', t4: 'pending' });
  const out = execFileSync(process.execPath, [CLI, dir, 'task', '1', 'failed'], { encoding: 'utf8' });
  assert.match(out, /updated 001-one\.md: status failed/);
  assert.match(out, /updated 002-two\.md: status blocked/);
  assert.match(readFileSync(join(dir, '003-three.md'), 'utf8'), /status: blocked/);
});

test('CLI writes overview updates', () => {
  const dir = planWith({ t1: 'pending', t2: 'pending', t3: 'pending', t4: 'pending' }, 'ready');
  execFileSync(process.execPath, [CLI, dir, 'overview', 'in_progress'], { encoding: 'utf8' });
  assert.match(readFileSync(join(dir, '000-overview.md'), 'utf8'), /status: in_progress/);
});

test('CLI exits 1 on illegal transitions and 2 on usage errors', () => {
  const dir = planWith({ t1: 'pending', t2: 'pending', t3: 'pending', t4: 'pending' });
  assert.throws(
    () => execFileSync(process.execPath, [CLI, dir, 'task', '1', 'done'], { stdio: 'pipe' }),
    (e: unknown) => (e as { status: number }).status === 1,
  );
  assert.throws(
    () => execFileSync(process.execPath, [CLI, dir, 'task', 'one'], { stdio: 'pipe' }),
    (e: unknown) => (e as { status: number }).status === 2,
  );
});

test('CLI overview done transition deletes the guard-rail scripts directory for that plan slug', () => {
  const dir = planWith({ t1: 'done', t2: 'done', t3: 'done', t4: 'done' }, 'in_progress');
  const projectRoot = mkdtempSync(join(tmpdir(), 'newton-guardrail-cwd-'));
  const guardDir = join(projectRoot, '.newton', 'tmp', 'scripts', 'demo');
  mkdirSync(guardDir, { recursive: true });
  writeFileSync(join(guardDir, 'check-migrations.ts'), '// guard rail\n');

  execFileSync(process.execPath, [CLI, dir, 'overview', 'done'], { encoding: 'utf8', cwd: projectRoot });

  assert.equal(existsSync(guardDir), false);
});

test('CLI overview transition other than done leaves any guard-rail scripts directory untouched', () => {
  const dir = planWith({ t1: 'pending', t2: 'pending', t3: 'pending', t4: 'pending' }, 'ready');
  const projectRoot = mkdtempSync(join(tmpdir(), 'newton-guardrail-cwd-'));
  const guardDir = join(projectRoot, '.newton', 'tmp', 'scripts', 'demo');
  mkdirSync(guardDir, { recursive: true });
  writeFileSync(join(guardDir, 'check-migrations.ts'), '// guard rail\n');

  execFileSync(process.execPath, [CLI, dir, 'overview', 'in_progress'], { encoding: 'utf8', cwd: projectRoot });

  assert.equal(existsSync(guardDir), true);
});
