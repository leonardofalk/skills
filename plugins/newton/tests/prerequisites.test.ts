import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlanDir } from '../scripts/lib/plan.ts';
import { checkPrerequisites } from '../scripts/lib/prerequisites.ts';

function writePlan(dir: string, overview: string, tasks: Record<string, string> = {}): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '000-overview.md'), overview);
  for (const [name, content] of Object.entries(tasks)) writeFileSync(join(dir, name), content);
}

function seededRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'newton-prereq-'));
  mkdirSync(join(root, '.newton', 'specs'), { recursive: true });
  return root;
}

test('no prerequisites declared produces no findings', () => {
  const root = seededRoot();
  const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir, '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  assert.deepEqual(checkPrerequisites(plan, root), []);
});

test('a done prerequisite produces no findings', () => {
  const root = seededRoot();
  writePlan(join(root, '.newton', 'specs', '2026-01-01-prereq'),
    '---\nplan: prereq\ncreated: 2026-01-01\nstatus: done\ntasks: 1\n---\n# P\n');
  const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-prereq\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  assert.deepEqual(checkPrerequisites(plan, root), []);
});

test('a not-done prerequisite produces one error finding naming the folder, slug, and status', () => {
  const root = seededRoot();
  writePlan(join(root, '.newton', 'specs', '2026-01-01-prereq'),
    '---\nplan: prereq\ncreated: 2026-01-01\nstatus: in_progress\ntasks: 1\n---\n# P\n');
  const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-prereq\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  const findings = checkPrerequisites(plan, root);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
  assert.equal(findings[0].file, '000-overview.md');
  assert.match(findings[0].message, /prerequisite "2026-01-01-prereq" \(plan: prereq\) is not done yet \(status: in_progress\)/);
});

test('a missing prerequisite directory produces one error finding, not a thrown exception', () => {
  const root = seededRoot();
  const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-nonexistent\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  const findings = checkPrerequisites(plan, root);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
  assert.match(findings[0].message, /prerequisite "2026-01-01-nonexistent" could not be loaded/);
});

test('a prerequisite that exists but fails its own frontmatter validation is reported, not thrown', () => {
  const root = seededRoot();
  writePlan(join(root, '.newton', 'specs', '2026-01-01-broken'),
    '---\nplan: broken\ncreated: 2026-01-01\nstatus: wat\ntasks: 1\n---\n# Broken\n');
  const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-broken\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  const findings = checkPrerequisites(plan, root);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /prerequisite "2026-01-01-broken" could not be loaded/);
});

test('multiple prerequisites: only the not-done one produces a finding', () => {
  const root = seededRoot();
  writePlan(join(root, '.newton', 'specs', '2026-01-01-done-one'),
    '---\nplan: done-one\ncreated: 2026-01-01\nstatus: done\ntasks: 1\n---\n# One\n');
  writePlan(join(root, '.newton', 'specs', '2026-01-01-pending-one'),
    '---\nplan: pending-one\ncreated: 2026-01-01\nstatus: ready\ntasks: 1\n---\n# Two\n');
  const dependentDir = join(root, '.newton', 'specs', '2026-01-02-dependent');
  writePlan(dependentDir,
    '---\nplan: dependent\ncreated: 2026-01-02\nstatus: draft\ntasks: 1\nprerequisites:\n  - 2026-01-01-done-one\n  - 2026-01-01-pending-one\n---\n# D\n');
  const plan = loadPlanDir(dependentDir);
  const findings = checkPrerequisites(plan, root);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /2026-01-01-pending-one/);
});
