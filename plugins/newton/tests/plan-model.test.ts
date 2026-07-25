import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseTaskFrontmatter, parseOverviewFrontmatter, loadPlanDir, PlanValidationError,
} from '../scripts/lib/plan.ts';

const TASK_FM = {
  task: 3, slug: 'build-x', requires: [1, 2], status: 'pending',
  model: 'sonnet', effort: 'medium', skills: ['my-skill'], files: ['src/a.ts'],
};

test('parseTaskFrontmatter accepts a full valid map and defaults optionals', () => {
  const fm = parseTaskFrontmatter({ task: 1, slug: 'a', requires: [], status: 'pending', files: ['x.md'] }, 'f.md');
  assert.deepEqual(fm, {
    task: 1, slug: 'a', requires: [], status: 'pending',
    model: undefined, effort: undefined, agent: undefined, skills: [], files: ['x.md'],
  });
});

test('parseTaskFrontmatter aggregates every issue in one throw', () => {
  try {
    parseTaskFrontmatter({ task: 0, slug: 'Bad Slug', status: 'nope', files: [], extra: 1 }, 'f.md');
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e instanceof PlanValidationError);
    const text = e.issues.join('\n');
    for (const needle of ['"task"', '"slug"', '"requires"', '"status"', '"files"', 'unknown frontmatter key "extra"']) {
      assert.match(text, new RegExp(needle.replace(/[".]/g, (c) => `\\${c}`)));
    }
    assert.ok(e.issues.every((i) => i.startsWith('f.md: ')));
  }
});

test('parseTaskFrontmatter rejects absolute and dot-dot paths', () => {
  for (const bad of ['/etc/passwd', 'a/../b.ts', './x.ts']) {
    assert.throws(
      () => parseTaskFrontmatter({ ...TASK_FM, files: [bad] }, 'f.md'),
      PlanValidationError,
    );
  }
});

test('parseOverviewFrontmatter defaults hooks to empty flat point lists', () => {
  const ov = parseOverviewFrontmatter({ plan: 'p', created: '2026-07-19', status: 'draft', tasks: 2 }, 'o.md');
  assert.deepEqual(ov.hooks, {
    before_plan: [], after_plan: [], before_work: [], after_work: [],
  });
});

test('parseOverviewFrontmatter parses hook entries, check, and defaults continue_on_error', () => {
  const ov = parseOverviewFrontmatter({
    plan: 'p', created: '2026-07-19', status: 'approved', tasks: 1,
    hooks: {
      before_plan: [{ uses: 'skill:x' }, { uses: 'script:y.ts', continue_on_error: true }],
      before_work: [{ uses: 'script:.newton/tmp/scripts/p/check.ts', check: 'exit 0 if lint clean' }],
    },
  }, 'o.md');
  assert.deepEqual(ov.hooks.before_plan, [
    { uses: 'skill:x', continue_on_error: false },
    { uses: 'script:y.ts', continue_on_error: true },
  ]);
  assert.deepEqual(ov.hooks.after_plan, []);
  assert.deepEqual(ov.hooks.before_work, [
    { uses: 'script:.newton/tmp/scripts/p/check.ts', continue_on_error: false, check: 'exit 0 if lint clean' },
  ]);
  assert.deepEqual(ov.hooks.after_work, []);
});

test('parseOverviewFrontmatter rejects bad hooks shapes', () => {
  for (const hooks of [
    { deploy: {} },
    { on_save: [] },
    { before_plan: [{ uses: 'not-a-ref' }] },
    { before_plan: [{ uses: 'skill:x', wat: 1 }] },
    { before_plan: [{ uses: 'skill:x', check: 1 }] },
  ]) {
    assert.throws(
      () => parseOverviewFrontmatter({ plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1, hooks }, 'o.md'),
      PlanValidationError,
    );
  }
});

test('parseOverviewFrontmatter rejects old before_write/after_write with a migration hint', () => {
  try {
    parseOverviewFrontmatter({
      plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1,
      hooks: { before_write: [], after_write: [] },
    }, 'o.md');
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e instanceof PlanValidationError);
    const text = e.issues.join('\n');
    assert.match(text, /hooks: "before_write" is now "before_plan"/);
    assert.match(text, /hooks: "after_write" is now "after_plan"/);
  }
});

test('parseOverviewFrontmatter rejects old before_task/after_task as deleted, not renamed', () => {
  try {
    parseOverviewFrontmatter({
      plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1,
      hooks: { before_task: [], after_task: [] },
    }, 'o.md');
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e instanceof PlanValidationError);
    const text = e.issues.join('\n');
    assert.match(text, /hooks: "before_task" was deleted, not renamed — per-task hooks no longer exist/);
    assert.match(text, /hooks: "after_task" was deleted, not renamed — per-task hooks no longer exist/);
  }
});

test('parseOverviewFrontmatter defaults prerequisites to an empty array', () => {
  const ov = parseOverviewFrontmatter({ plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1 }, 'o.md');
  assert.deepEqual(ov.prerequisites, []);
});

test('parseOverviewFrontmatter accepts a list of prerequisite plan directories', () => {
  const ov = parseOverviewFrontmatter({
    plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1,
    prerequisites: ['2026-07-19-newton-planning-core', '2026-07-20-newton-knowledge-server'],
  }, 'o.md');
  assert.deepEqual(ov.prerequisites, ['2026-07-19-newton-planning-core', '2026-07-20-newton-knowledge-server']);
});

test('parseOverviewFrontmatter rejects a non-array or empty-string prerequisites entry', () => {
  assert.throws(
    () => parseOverviewFrontmatter(
      { plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1, prerequisites: 'nope' }, 'o.md',
    ),
    PlanValidationError,
  );
  assert.throws(
    () => parseOverviewFrontmatter(
      { plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1, prerequisites: [''] }, 'o.md',
    ),
    PlanValidationError,
  );
});

function writePlanDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'newton-plan-'));
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

const OVERVIEW = '---\nplan: demo\ncreated: 2026-07-19\nstatus: approved\ntasks: 2\n---\n# Demo\n';
const T1 = '---\ntask: 1\nslug: first\nrequires: []\nstatus: pending\nfiles:\n  - a.ts\n---\n# One\n';
const T2 = '---\ntask: 2\nslug: second\nrequires: [1]\nstatus: pending\nfiles:\n  - b.ts\n---\n# Two\n';

test('loadPlanDir loads overview and tasks sorted by number', () => {
  const dir = writePlanDir({ '000-overview.md': OVERVIEW, '002-second.md': T2, '001-first.md': T1 });
  const plan = loadPlanDir(dir);
  assert.equal(plan.overview.plan, 'demo');
  assert.deepEqual(plan.tasks.map((t) => t.frontmatter.task), [1, 2]);
  assert.equal(plan.tasks[0].file, '001-first.md');
  assert.equal(plan.tasks[0].sizeBytes, Buffer.byteLength(T1));
  assert.equal(plan.tasks[0].body, '# One\n');
});

test('loadPlanDir requires exactly one overview', () => {
  const dir = writePlanDir({ '001-first.md': T1 });
  assert.throws(() => loadPlanDir(dir), /exactly one 000-/);
});

test('loadPlanDir rejects filename/frontmatter mismatches', () => {
  const dir = writePlanDir({ '000-overview.md': OVERVIEW, '001-wrong.md': T1 });
  assert.throws(() => loadPlanDir(dir), /001-wrong\.md.*expected filename "001-first\.md"/s);
});

test('loadPlanDir aggregates issues across files instead of stopping at the first', () => {
  const badT2 = T2.replace('status: pending', 'status: wat');
  const dir = writePlanDir({ '000-overview.md': OVERVIEW, '001-wrong.md': T1, '002-second.md': badT2 });
  try {
    loadPlanDir(dir);
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e instanceof PlanValidationError);
    assert.match(e.issues.join('\n'), /001-wrong\.md/);
    assert.match(e.issues.join('\n'), /002-second\.md/);
  }
});

test('loadPlanDir reports unreadable directory loudly', () => {
  assert.throws(() => loadPlanDir('/nonexistent/newton'), /cannot read plan directory/);
});
