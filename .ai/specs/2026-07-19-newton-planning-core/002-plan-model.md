---
task: 2
slug: plan-model
requires: [1]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/scripts/lib/types.ts
  - plugins/newton/scripts/lib/plan.ts
  - plugins/newton/tests/plan-model.test.ts
---

# Task Two — Plan domain types and directory loader

Read `000-overview.md` first. Requires Task 1 (`yaml-lite.ts`,
`frontmatter.ts`).

This task turns raw frontmatter into typed, validated structures and
loads a whole `.ai/specs/<plan>/` directory. Validation is strict:
unknown keys are errors, and issues aggregate per run (one loud throw
listing everything, not death by a thousand reruns).

**Interfaces (produced — later tasks import these exact names):**

```ts
// types.ts
export const TASK_STATUSES = ['pending', 'in_progress', 'done', 'failed', 'blocked'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const PLAN_STATUSES = ['draft', 'approved', 'ready', 'in_progress', 'done'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];
export interface HookEntry { uses: string; continue_on_error: boolean }
export interface PhaseHooks {
  plan: { before_write: HookEntry[]; after_write: HookEntry[] };
  work: { before_task: HookEntry[]; after_task: HookEntry[] };
}
export interface TaskFrontmatter {
  task: number; slug: string; requires: number[]; status: TaskStatus;
  model?: string; effort?: string; agent?: string; skills: string[]; files: string[];
}
export interface OverviewFrontmatter {
  plan: string; created: string; status: PlanStatus; tasks: number; hooks: PhaseHooks;
}
export interface PlanTask {
  file: string; content: string; body: string; sizeBytes: number; frontmatter: TaskFrontmatter;
}
export interface PlanDir {
  dir: string; overviewFile: string; overviewContent: string;
  overview: OverviewFrontmatter; tasks: PlanTask[];
}

// plan.ts
export class PlanValidationError extends Error { readonly issues: string[] }
export function emptyHooks(): PhaseHooks;
export function parseTaskFrontmatter(data: YamlMap, file: string): TaskFrontmatter;
export function parseOverviewFrontmatter(data: YamlMap, file: string): OverviewFrontmatter;
export function loadPlanDir(dir: string): PlanDir;
```

**Constraint reminder:** no TypeScript parameter properties, no enums
(not erasable under type stripping). Never mutate inputs.

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/plan-model.test.ts`:

```ts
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

test('parseOverviewFrontmatter defaults hooks to empty phase lists', () => {
  const ov = parseOverviewFrontmatter({ plan: 'p', created: '2026-07-19', status: 'draft', tasks: 2 }, 'o.md');
  assert.deepEqual(ov.hooks, {
    plan: { before_write: [], after_write: [] },
    work: { before_task: [], after_task: [] },
  });
});

test('parseOverviewFrontmatter parses hook entries and defaults continue_on_error', () => {
  const ov = parseOverviewFrontmatter({
    plan: 'p', created: '2026-07-19', status: 'approved', tasks: 1,
    hooks: { plan: { before_write: [{ uses: 'skill:x' }, { uses: 'script:y.ts', continue_on_error: true }] } },
  }, 'o.md');
  assert.deepEqual(ov.hooks.plan.before_write, [
    { uses: 'skill:x', continue_on_error: false },
    { uses: 'script:y.ts', continue_on_error: true },
  ]);
  assert.deepEqual(ov.hooks.work, { before_task: [], after_task: [] });
});

test('parseOverviewFrontmatter rejects bad hooks shapes', () => {
  for (const hooks of [
    { deploy: {} },
    { plan: { on_save: [] } },
    { plan: { before_write: [{ uses: 'not-a-ref' }] } },
    { plan: { before_write: [{ uses: 'skill:x', wat: 1 }] } },
  ]) {
    assert.throws(
      () => parseOverviewFrontmatter({ plan: 'p', created: '2026-07-19', status: 'draft', tasks: 1, hooks }, 'o.md'),
      PlanValidationError,
    );
  }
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/plan-model.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` for `../scripts/lib/plan.ts`.

- [ ] **Step 3: Create `plugins/newton/scripts/lib/types.ts`**

Exactly the `types.ts` block from **Interfaces** above, as a complete
file (no additions, no omissions).

- [ ] **Step 4: Implement `plugins/newton/scripts/lib/plan.ts`**

```ts
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { extractFrontmatter } from './frontmatter.ts';
import type { YamlMap, YamlValue } from './yaml-lite.ts';
import {
  PLAN_STATUSES, TASK_STATUSES,
  type HookEntry, type OverviewFrontmatter, type PhaseHooks, type PlanDir,
  type PlanStatus, type PlanTask, type TaskFrontmatter, type TaskStatus,
} from './types.ts';

export class PlanValidationError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(issues.join('\n'));
    this.name = 'PlanValidationError';
    this.issues = issues;
  }
}

class Issues {
  readonly file: string;
  readonly list: string[] = [];
  constructor(file: string) {
    this.file = file;
  }
  add(msg: string): void {
    this.list.push(`${this.file}: ${msg}`);
  }
  throwIfAny(): void {
    if (this.list.length > 0) throw new PlanValidationError(this.list);
  }
}

const KEBAB = /^[a-z][a-z0-9-]*$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HOOK_USES = /^(skill|script):.+$/;
const TASK_KEYS = ['task', 'slug', 'requires', 'status', 'model', 'effort', 'agent', 'skills', 'files'];
const OVERVIEW_KEYS = ['plan', 'created', 'status', 'tasks', 'hooks'];

function isPositiveInt(v: YamlValue | undefined): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

function isMap(v: YamlValue | undefined): v is YamlMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkUnknownKeys(data: YamlMap, allowed: string[], issues: Issues): void {
  for (const key of Object.keys(data)) {
    if (!allowed.includes(key)) issues.add(`unknown frontmatter key "${key}"`);
  }
}

function relPathOk(p: string): boolean {
  if (p.startsWith('/') || p.includes('\\')) return false;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

export function emptyHooks(): PhaseHooks {
  return {
    plan: { before_write: [], after_write: [] },
    work: { before_task: [], after_task: [] },
  };
}

function parseHookEntries(v: YamlValue | undefined, where: string, issues: Issues): HookEntry[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    issues.add(`${where} must be an array`);
    return [];
  }
  const out: HookEntry[] = [];
  for (const entry of v) {
    if (!isMap(entry)) {
      issues.add(`${where} entries must be maps with a "uses" key`);
      continue;
    }
    for (const k of Object.keys(entry)) {
      if (k !== 'uses' && k !== 'continue_on_error') issues.add(`${where}: unknown hook key "${k}"`);
    }
    if (typeof entry.uses !== 'string' || !HOOK_USES.test(entry.uses)) {
      issues.add(`${where}: "uses" must match skill:<name> or script:<path>`);
      continue;
    }
    if (entry.continue_on_error !== undefined && typeof entry.continue_on_error !== 'boolean') {
      issues.add(`${where}: "continue_on_error" must be a boolean`);
      continue;
    }
    out.push({ uses: entry.uses, continue_on_error: entry.continue_on_error === true });
  }
  return out;
}

function parseHooks(v: YamlValue | undefined, issues: Issues): PhaseHooks {
  const hooks = emptyHooks();
  if (v === undefined) return hooks;
  if (!isMap(v)) {
    issues.add('"hooks" must be a map');
    return hooks;
  }
  const points: Record<'plan' | 'work', string[]> = {
    plan: ['before_write', 'after_write'],
    work: ['before_task', 'after_task'],
  };
  for (const phase of Object.keys(v)) {
    if (phase !== 'plan' && phase !== 'work') {
      issues.add(`hooks: unknown phase "${phase}"`);
      continue;
    }
    const phaseVal = v[phase];
    if (!isMap(phaseVal)) {
      issues.add(`hooks.${phase} must be a map`);
      continue;
    }
    for (const point of Object.keys(phaseVal)) {
      if (!points[phase].includes(point)) {
        issues.add(`hooks.${phase}: unknown hook point "${point}"`);
        continue;
      }
      const entries = parseHookEntries(phaseVal[point], `hooks.${phase}.${point}`, issues);
      (hooks[phase] as unknown as Record<string, HookEntry[]>)[point] = entries;
    }
  }
  return hooks;
}

export function parseTaskFrontmatter(data: YamlMap, file: string): TaskFrontmatter {
  const issues = new Issues(file);
  checkUnknownKeys(data, TASK_KEYS, issues);
  if (!isPositiveInt(data.task)) issues.add('"task" must be a positive integer');
  if (typeof data.slug !== 'string' || !KEBAB.test(data.slug)) issues.add('"slug" must be kebab-case');
  const requires: number[] = [];
  if (!Array.isArray(data.requires)) {
    issues.add('"requires" must be an array (use [] when empty)');
  } else {
    for (const r of data.requires) {
      if (isPositiveInt(r)) requires.push(r);
      else issues.add(`"requires" entries must be positive integers, got ${JSON.stringify(r)}`);
    }
  }
  if (typeof data.status !== 'string' || !(TASK_STATUSES as readonly string[]).includes(data.status)) {
    issues.add(`"status" must be one of: ${TASK_STATUSES.join(', ')}`);
  }
  for (const key of ['model', 'effort', 'agent']) {
    if (data[key] !== undefined && typeof data[key] !== 'string') issues.add(`"${key}" must be a string`);
  }
  const skills: string[] = [];
  if (data.skills !== undefined) {
    if (!Array.isArray(data.skills)) issues.add('"skills" must be an array of strings');
    else for (const s of data.skills) {
      if (typeof s === 'string') skills.push(s);
      else issues.add('"skills" entries must be strings');
    }
  }
  const files: string[] = [];
  if (!Array.isArray(data.files) || data.files.length === 0) {
    issues.add('"files" must be a non-empty array of repo-relative paths');
  } else {
    for (const f of data.files) {
      if (typeof f === 'string' && relPathOk(f)) files.push(f);
      else issues.add(`"files" entry must be a repo-relative path without "." or "..": ${JSON.stringify(f)}`);
    }
  }
  issues.throwIfAny();
  return {
    task: data.task as number,
    slug: data.slug as string,
    requires,
    status: data.status as TaskStatus,
    model: data.model as string | undefined,
    effort: data.effort as string | undefined,
    agent: data.agent as string | undefined,
    skills,
    files,
  };
}

export function parseOverviewFrontmatter(data: YamlMap, file: string): OverviewFrontmatter {
  const issues = new Issues(file);
  checkUnknownKeys(data, OVERVIEW_KEYS, issues);
  if (typeof data.plan !== 'string' || !KEBAB.test(data.plan)) issues.add('"plan" must be kebab-case');
  if (typeof data.created !== 'string' || !ISO_DATE.test(data.created)) issues.add('"created" must be YYYY-MM-DD');
  if (typeof data.status !== 'string' || !(PLAN_STATUSES as readonly string[]).includes(data.status)) {
    issues.add(`"status" must be one of: ${PLAN_STATUSES.join(', ')}`);
  }
  if (!isPositiveInt(data.tasks)) issues.add('"tasks" must be a positive integer');
  const hooks = parseHooks(data.hooks, issues);
  issues.throwIfAny();
  return {
    plan: data.plan as string,
    created: data.created as string,
    status: data.status as PlanStatus,
    tasks: data.tasks as number,
    hooks,
  };
}

const TASK_FILE = /^\d{3}-[a-z][a-z0-9-]*\.md$/;

export function loadPlanDir(dir: string): PlanDir {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    throw new PlanValidationError([`cannot read plan directory: ${dir}`]);
  }
  const mdNames = names.filter((n) => TASK_FILE.test(n)).sort();
  const overviewNames = mdNames.filter((n) => n.startsWith('000-'));
  if (overviewNames.length !== 1) {
    throw new PlanValidationError([`${dir}: expected exactly one 000-*.md overview, found ${overviewNames.length}`]);
  }
  const overviewFile = overviewNames[0];
  const overviewContent = readFileSync(join(dir, overviewFile), 'utf8');
  const overview = parseOverviewFrontmatter(extractFrontmatter(overviewContent).data, overviewFile);

  const issues: string[] = [];
  const tasks: PlanTask[] = [];
  for (const name of mdNames) {
    if (name === overviewFile) continue;
    const content = readFileSync(join(dir, name), 'utf8');
    try {
      const { data, body } = extractFrontmatter(content);
      const frontmatter = parseTaskFrontmatter(data, name);
      const expected = `${String(frontmatter.task).padStart(3, '0')}-${frontmatter.slug}.md`;
      if (name !== expected) {
        issues.push(`${name}: expected filename "${expected}" from frontmatter task/slug`);
        continue;
      }
      tasks.push({ file: name, content, body, sizeBytes: Buffer.byteLength(content), frontmatter });
    } catch (e) {
      if (e instanceof PlanValidationError) issues.push(...e.issues);
      else issues.push(`${name}: ${(e as Error).message}`);
    }
  }
  if (issues.length > 0) throw new PlanValidationError(issues);
  return { dir, overviewFile, overviewContent, overview, tasks };
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/plan-model.test.ts`
Expected: PASS — all tests, 0 failures. Also re-run Task 1 tests to
confirm nothing regressed:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 6: Commit**

```bash
git add plugins/newton/scripts/lib/types.ts plugins/newton/scripts/lib/plan.ts plugins/newton/tests/plan-model.test.ts
git commit -m "$(cat <<'EOF'
feat: add plan domain types and validating directory loader

Strict frontmatter validation (unknown keys are errors), aggregated
per-run issues, hooks parsing with defaults, filename contract checks.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
