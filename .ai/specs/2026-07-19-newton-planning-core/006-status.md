---
task: 6
slug: status
requires: [2]
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/lib/status.ts
  - plugins/newton/scripts/plan-status.ts
  - plugins/newton/tests/status.test.ts
---

# Task Six — Status transition library and plan-status CLI

Read `000-overview.md` first. Requires Task 2.

`plan-status.ts` is the **sole writer** of status frontmatter — agents
never edit status by hand. The library is pure (returns new file
contents); only the CLI touches disk. Failing a task auto-cascades
`blocked` onto every transitive dependent that is still `pending`.

Legal transitions — task: `pending → in_progress`,
`in_progress → done | failed`, `failed → pending`, `blocked → pending`
(the `pending → blocked` cascade is internal, applied only as part of
a `failed` transition). Overview:
`draft → approved → ready → in_progress → done`, one step at a time.

**Interfaces (produced):**

```ts
// lib/status.ts
export class StatusError extends Error {}
export interface FileUpdate { file: string; content: string }
export function transitiveDependents(plan: PlanDir, taskNumber: number): number[]; // sorted
export function transitionTask(plan: PlanDir, taskNumber: number, next: TaskStatus): FileUpdate[];
export function transitionOverview(plan: PlanDir, next: PlanStatus): FileUpdate;

// plan-status.ts (CLI)
//   node plan-status.ts <plan-dir> task <number> <status>
//   node plan-status.ts <plan-dir> overview <status>
export function main(argv: string[]): number; // 0 ok, 1 error, 2 usage
```

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/status.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/status.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` for `../scripts/lib/status.ts`.

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/status.ts`**

```ts
import { updateFrontmatterField } from './frontmatter.ts';
import type { PlanDir, PlanStatus, TaskStatus } from './types.ts';

export class StatusError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StatusError';
  }
}

export interface FileUpdate { file: string; content: string }

const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  pending: ['in_progress'],
  in_progress: ['done', 'failed'],
  failed: ['pending'],
  blocked: ['pending'],
  done: [],
};

const PLAN_TRANSITIONS: Record<PlanStatus, readonly PlanStatus[]> = {
  draft: ['approved'],
  approved: ['ready'],
  ready: ['in_progress'],
  in_progress: ['done'],
  done: [],
};

export function transitiveDependents(plan: PlanDir, taskNumber: number): number[] {
  const out: number[] = [];
  const queue = [taskNumber];
  const seen = new Set<number>([taskNumber]);
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const t of plan.tasks) {
      const n = t.frontmatter.task;
      if (!seen.has(n) && t.frontmatter.requires.includes(id)) {
        seen.add(n);
        out.push(n);
        queue.push(n);
      }
    }
  }
  return [...out].sort((a, b) => a - b);
}

export function transitionTask(plan: PlanDir, taskNumber: number, next: TaskStatus): FileUpdate[] {
  const task = plan.tasks.find((t) => t.frontmatter.task === taskNumber);
  if (task === undefined) throw new StatusError(`no task ${taskNumber} in ${plan.dir}`);
  const current = task.frontmatter.status;
  if (!TASK_TRANSITIONS[current].includes(next)) {
    const allowed = TASK_TRANSITIONS[current].join(', ') || 'none';
    throw new StatusError(`illegal transition for task ${taskNumber}: ${current} -> ${next} (allowed: ${allowed})`);
  }
  const updates: FileUpdate[] = [
    { file: task.file, content: updateFrontmatterField(task.content, 'status', next) },
  ];
  if (next === 'failed') {
    for (const depId of transitiveDependents(plan, taskNumber)) {
      const dep = plan.tasks.find((t) => t.frontmatter.task === depId)!;
      if (dep.frontmatter.status === 'pending') {
        updates.push({ file: dep.file, content: updateFrontmatterField(dep.content, 'status', 'blocked') });
      }
    }
  }
  return updates;
}

export function transitionOverview(plan: PlanDir, next: PlanStatus): FileUpdate {
  const current = plan.overview.status;
  if (!PLAN_TRANSITIONS[current].includes(next)) {
    const allowed = PLAN_TRANSITIONS[current].join(', ') || 'none';
    throw new StatusError(`illegal overview transition: ${current} -> ${next} (allowed: ${allowed})`);
  }
  return { file: plan.overviewFile, content: updateFrontmatterField(plan.overviewContent, 'status', next) };
}
```

- [ ] **Step 4: Implement `plugins/newton/scripts/plan-status.ts`**

```ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
import { PLAN_STATUSES, TASK_STATUSES, type PlanStatus, type TaskStatus } from './lib/types.ts';
import { transitionTask, transitionOverview, StatusError, type FileUpdate } from './lib/status.ts';

const USAGE =
  'usage: plan-status.ts <plan-dir> task <number> <status>\n' +
  '       plan-status.ts <plan-dir> overview <status>\n';

function statusOf(update: FileUpdate): string {
  const m = /^status: (.+)$/m.exec(update.content);
  return m === null ? 'unknown' : m[1];
}

export function main(argv: string[]): number {
  const [dir, kind, ...rest] = argv;
  if (dir === undefined || (kind !== 'task' && kind !== 'overview')) {
    process.stderr.write(USAGE);
    return 2;
  }
  try {
    const plan = loadPlanDir(dir);
    let updates: FileUpdate[];
    if (kind === 'task') {
      const [numberArg, statusArg, ...extra] = rest;
      const taskNumber = Number(numberArg);
      if (!Number.isInteger(taskNumber) || statusArg === undefined || extra.length > 0 ||
          !(TASK_STATUSES as readonly string[]).includes(statusArg)) {
        process.stderr.write(USAGE);
        return 2;
      }
      updates = transitionTask(plan, taskNumber, statusArg as TaskStatus);
    } else {
      const [statusArg, ...extra] = rest;
      if (statusArg === undefined || extra.length > 0 ||
          !(PLAN_STATUSES as readonly string[]).includes(statusArg)) {
        process.stderr.write(USAGE);
        return 2;
      }
      updates = [transitionOverview(plan, statusArg as PlanStatus)];
    }
    for (const u of updates) {
      writeFileSync(join(dir, u.file), u.content);
      process.stdout.write(`updated ${u.file}: status ${statusOf(u)}\n`);
    }
    return 0;
  } catch (e) {
    if (e instanceof PlanValidationError || e instanceof StatusError) {
      process.stderr.write(`${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/status.test.ts`
Expected: PASS. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 6: Commit**

```bash
git add plugins/newton/scripts/lib/status.ts plugins/newton/scripts/plan-status.ts plugins/newton/tests/status.test.ts
git commit -m "$(cat <<'EOF'
feat: add status transition library and plan-status CLI

Sole writer of status frontmatter; legal-transition enforcement and
automatic blocked-cascade onto pending transitive dependents.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
