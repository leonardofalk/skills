import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPTS = new URL('../scripts/', import.meta.url).pathname;

function run(script: string, args: string[], cwd?: string): string {
  return execFileSync(process.execPath, [join(SCRIPTS, script), ...args], { encoding: 'utf8', ...(cwd ? { cwd } : {}) });
}

function buildPlan(): string {
  const dir = mkdtempSync(join(tmpdir(), 'newton-e2e-'));
  writeFileSync(join(dir, '000-overview.md'),
    '---\nplan: e2e-demo\ncreated: 2026-07-19\nstatus: draft\ntasks: 3\n---\n# E2E\n');
  const write = (n: number, slug: string, req: string) =>
    writeFileSync(join(dir, `00${n}-${slug}.md`),
      `---\ntask: ${n}\nslug: ${slug}\nrequires: ${req}\nstatus: pending\nfiles:\n  - out/${slug}.ts\n---\n# T${n}\n`);
  write(1, 'alpha', '[]');
  write(2, 'beta', '[1]');
  write(3, 'gamma', '[2]');
  return dir;
}

test('happy path: draft -> approved -> ready -> in_progress -> done, wave by wave', () => {
  const dir = buildPlan();
  assert.match(run('lint-plan.ts', [dir]), /plan lint: OK/);
  run('plan-status.ts', [dir, 'overview', 'approved']);
  run('plan-status.ts', [dir, 'overview', 'ready']);
  run('plan-status.ts', [dir, 'overview', 'in_progress']);
  for (const n of [1, 2, 3]) {
    assert.deepEqual(JSON.parse(run('plan-waves.ts', [dir, '--next'])).next, [n]);
    run('plan-status.ts', [dir, 'task', String(n), 'in_progress']);
    run('plan-status.ts', [dir, 'task', String(n), 'done']);
  }
  assert.deepEqual(JSON.parse(run('plan-waves.ts', [dir, '--next'])).next, []);
  run('plan-status.ts', [dir, 'overview', 'done']);
  assert.match(readFileSync(join(dir, '000-overview.md'), 'utf8'), /status: done/);
});

test('failure path: cascade blocks the chain, reset resumes it', () => {
  const dir = buildPlan();
  run('plan-status.ts', [dir, 'overview', 'approved']);
  run('plan-status.ts', [dir, 'overview', 'ready']);
  run('plan-status.ts', [dir, 'overview', 'in_progress']);
  run('plan-status.ts', [dir, 'task', '1', 'in_progress']);
  run('plan-status.ts', [dir, 'task', '1', 'failed']);
  const report = JSON.parse(run('plan-waves.ts', [dir]));
  assert.equal(report.statuses['2'], 'blocked');
  assert.equal(report.statuses['3'], 'blocked');
  assert.deepEqual(report.next, []);
  for (const n of ['1', '2', '3']) run('plan-status.ts', [dir, 'task', n, 'pending']);
  assert.deepEqual(JSON.parse(run('plan-waves.ts', [dir, '--next'])).next, [1]);
});

test('lint blocks a poisoned plan end-to-end', () => {
  const dir = buildPlan();
  const t2 = readFileSync(join(dir, '002-beta.md'), 'utf8');
  writeFileSync(join(dir, '002-beta.md'), `${t2}\nTODO: decide later\n`);
  assert.throws(
    () => run('lint-plan.ts', [dir]),
    (e: unknown) => (e as { status: number }).status === 1,
  );
});

function buildHookedPlan(): { root: string; dir: string; scriptsDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'newton-e2e-'));
  const slug = 'e2e-hooked';
  const dir = join(root, '.newton', 'specs', slug);
  mkdirSync(dir, { recursive: true });
  const scriptsDir = join(root, '.newton', 'tmp', 'scripts', slug);
  mkdirSync(scriptsDir, { recursive: true });
  const guardScript = join(scriptsDir, 'guard.sh');
  writeFileSync(guardScript, '#!/bin/sh\necho guard-rail-ok\nexit 0\n');
  chmodSync(guardScript, 0o755);
  writeFileSync(join(dir, '000-overview.md'),
    '---\n' +
    `plan: ${slug}\n` +
    'created: 2026-07-22\n' +
    'status: draft\n' +
    'tasks: 1\n' +
    'hooks:\n' +
    '  before_plan:\n' +
    `    - uses: script:${guardScript}\n` +
    '      check: guard rail passes before planning starts\n' +
    '  after_plan:\n' +
    '    - uses: skill:report-plan-done\n' +
    '  before_work:\n' +
    `    - uses: script:${guardScript}\n` +
    '      check: guard rail passes before work starts\n' +
    '  after_work:\n' +
    '    - uses: skill:report-work-done\n' +
    '---\n# E2E Hooked\n');
  writeFileSync(join(dir, '001-alpha.md'),
    '---\ntask: 1\nslug: alpha\nrequires: []\nstatus: pending\nfiles:\n  - out/alpha.ts\n---\n# T1\n');
  return { root, dir, scriptsDir };
}

test('hooked plan under .newton/specs walks lifecycle and cleans up guard rails on done', () => {
  const { root, dir, scriptsDir } = buildHookedPlan();
  assert.match(run('lint-plan.ts', [dir]), /plan lint: OK/);
  assert.equal(existsSync(scriptsDir), true);
  run('plan-status.ts', [dir, 'overview', 'approved'], root);
  run('plan-status.ts', [dir, 'overview', 'ready'], root);
  run('plan-status.ts', [dir, 'overview', 'in_progress'], root);
  assert.deepEqual(JSON.parse(run('plan-waves.ts', [dir, '--next'])).next, [1]);
  run('plan-status.ts', [dir, 'task', '1', 'in_progress'], root);
  run('plan-status.ts', [dir, 'task', '1', 'done'], root);
  assert.deepEqual(JSON.parse(run('plan-waves.ts', [dir, '--next'])).next, []);
  assert.equal(existsSync(scriptsDir), true, 'guard-rail scripts must survive until the done transition');
  run('plan-status.ts', [dir, 'overview', 'done'], root);
  assert.match(readFileSync(join(dir, '000-overview.md'), 'utf8'), /status: done/);
  assert.equal(existsSync(scriptsDir), false, 'guard-rail scripts must be removed once the plan reaches done');
});
