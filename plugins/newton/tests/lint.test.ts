import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlanDir } from '../scripts/lib/plan.ts';
import { defaultConfig } from '../scripts/lib/config.ts';
import { lintPlan } from '../scripts/lib/lint.ts';

const FIXTURE = new URL('./fixtures/valid-plan', import.meta.url).pathname;

function brokenCopy(mutate: (dir: string) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'newton-lint-'));
  cpSync(FIXTURE, dir, { recursive: true });
  mutate(dir);
  return dir;
}

function errorsOf(dir: string) {
  return lintPlan(loadPlanDir(dir), defaultConfig()).filter((f) => f.severity === 'error');
}

test('valid fixture lints clean', () => {
  assert.deepEqual(lintPlan(loadPlanDir(FIXTURE), defaultConfig()), []);
});

test('flags task-count mismatch against overview frontmatter', () => {
  const dir = brokenCopy((d) => {
    const ov = readFileSync(join(d, '000-overview.md'), 'utf8');
    writeFileSync(join(d, '000-overview.md'), ov.replace('tasks: 2', 'tasks: 5'));
  });
  assert.match(errorsOf(dir)[0].message, /tasks: 5 but 2 task files exist/);
});

test('flags placeholders in task bodies', () => {
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\nTODO: finish this\n`);
  });
  assert.match(errorsOf(dir)[0].message, /placeholder "TODO"/);
});

test('flags dependency cycles as DAG errors', () => {
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), t.replace('requires: []', 'requires: [2]'));
  });
  assert.match(errorsOf(dir)[0].message, /dependency cycle/);
});

test('flags same-wave file collisions', () => {
  const dir = brokenCopy((d) => {
    let t = readFileSync(join(d, '002-second.md'), 'utf8');
    t = t.replace('requires: [1]', 'requires: []').replace('src/two.ts', 'src/one.ts');
    writeFileSync(join(d, '002-second.md'), t);
  });
  assert.match(errorsOf(dir)[0].message, /same-wave collision: tasks 1, 2 both touch "src\/one\.ts"/);
});

test('enforces size budgets: warning above warn_kb, error above fail_kb', () => {
  const pad = (kb: number) => `x`.repeat(kb * 1024);
  const config = defaultConfig();
  config.plan.task_size = { warn_kb: 1, fail_kb: 2 };
  const warnDir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\n${pad(1)}\n`);
  });
  const warnings = lintPlan(loadPlanDir(warnDir), config).filter((f) => f.severity === 'warning');
  assert.match(warnings[0].message, /above the 1 KB warning threshold/);
  const failDir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\n${pad(2)}\n`);
  });
  const failErrors = lintPlan(loadPlanDir(failDir), config).filter((f) => f.severity === 'error');
  assert.match(failErrors[0].message, /above the 2 KB hard limit/);
});

test('flags duplicate slugs across different task numbers', () => {
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '002-second.md'), 'utf8');
    writeFileSync(join(d, '002-first.md'), t.replace('slug: second', 'slug: first'));
    rmSync(join(d, '002-second.md'));
  });
  assert.match(errorsOf(dir)[0].message, /duplicate slug "first" used by tasks 1, 2/);
});

const CLI = new URL('../scripts/lint-plan.ts', import.meta.url).pathname;

test('CLI exits 0 with OK on the valid fixture', () => {
  const out = execFileSync(process.execPath, [CLI, FIXTURE], { encoding: 'utf8' });
  assert.match(out, /plan lint: OK/);
});

test('CLI exits 1 and prints findings on a broken plan', () => {
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\nTBD\n`);
  });
  try {
    execFileSync(process.execPath, [CLI, dir], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /placeholder "TBD"/);
  }
});

test('CLI exits 2 on usage errors', () => {
  assert.throws(
    () => execFileSync(process.execPath, [CLI], { encoding: 'utf8', stdio: 'pipe' }),
    (e: unknown) => (e as { status: number }).status === 2,
  );
});

test('CLI honors --root for .newton/config.json budgets', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-root-'));
  mkdirSync(join(root, '.newton'), { recursive: true });
  writeFileSync(join(root, '.newton', 'config.json'), JSON.stringify({ plan: { task_size: { warn_kb: 1, fail_kb: 1 } } }));
  const dir = brokenCopy((d) => {
    const t = readFileSync(join(d, '001-first.md'), 'utf8');
    writeFileSync(join(d, '001-first.md'), `${t}\n${'y'.repeat(1500)}\n`);
  });
  try {
    execFileSync(process.execPath, [CLI, dir, '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    assert.match((e as { stdout: string }).stdout, /above the 1 KB hard limit/);
  }
});

function buildRootWithPrereq(prereqStatus: string): { root: string; dependentDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'newton-prereq-root-'));
  const specs = join(root, '.newton', 'specs');
  mkdirSync(specs, { recursive: true });

  const prereqDir = join(specs, '2026-01-01-prereq-plan');
  mkdirSync(prereqDir, { recursive: true });
  writeFileSync(join(prereqDir, '000-overview.md'),
    `---\nplan: prereq-plan\ncreated: 2026-01-01\nstatus: ${prereqStatus}\ntasks: 1\n---\n# Prereq\n`);

  const dependentDir = join(specs, '2026-01-02-dependent-plan');
  mkdirSync(dependentDir, { recursive: true });
  writeFileSync(join(dependentDir, '000-overview.md'),
    '---\nplan: dependent-plan\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-prereq-plan\n---\n# Dependent\n');
  writeFileSync(join(dependentDir, '001-only.md'),
    '---\ntask: 1\nslug: only\nrequires: []\nstatus: pending\nfiles:\n  - out.ts\n---\n# T1\n');

  return { root, dependentDir };
}

test('CLI passes when a declared prerequisite is done', () => {
  const { root, dependentDir } = buildRootWithPrereq('done');
  const out = execFileSync(process.execPath, [CLI, dependentDir, '--root', root], { encoding: 'utf8' });
  assert.match(out, /plan lint: OK/);
});

test('CLI fails loudly when a declared prerequisite is not done', () => {
  const { root, dependentDir } = buildRootWithPrereq('in_progress');
  try {
    execFileSync(process.execPath, [CLI, dependentDir, '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /prerequisite "2026-01-01-prereq-plan" \(plan: prereq-plan\) is not done yet \(status: in_progress\)/);
  }
});

test('CLI fails loudly when a declared prerequisite directory does not exist', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-prereq-root-'));
  mkdirSync(join(root, '.newton', 'specs'), { recursive: true });
  const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent-plan');
  mkdirSync(dependentDir, { recursive: true });
  writeFileSync(join(dependentDir, '000-overview.md'),
    '---\nplan: dependent-plan\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-nonexistent\n---\n# Dependent\n');
  writeFileSync(join(dependentDir, '001-only.md'),
    '---\ntask: 1\nslug: only\nrequires: []\nstatus: pending\nfiles:\n  - out.ts\n---\n# T1\n');
  try {
    execFileSync(process.execPath, [CLI, dependentDir, '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /prerequisite "2026-01-01-nonexistent" could not be loaded/);
  }
});

test('CLI reports both a lint finding and a prerequisite finding together when both are broken', () => {
  const { root, dependentDir } = buildRootWithPrereq('ready');
  const t1 = readFileSync(join(dependentDir, '001-only.md'), 'utf8');
  writeFileSync(join(dependentDir, '001-only.md'), `${t1}\nTODO: fill in\n`);
  try {
    execFileSync(process.execPath, [CLI, dependentDir, '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /placeholder "TODO"/);
    assert.match(err.stdout, /prerequisite "2026-01-01-prereq-plan".*is not done yet \(status: ready\)/);
  }
});
