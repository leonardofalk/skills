---
task: 12
slug: e2e-verification
requires: [7, 11]
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/tests/e2e-lifecycle.test.ts
---

# Task Twelve — End-to-end lifecycle verification

Read `000-overview.md` first, including "Plan-Time Deviations"
(`claude plugin eval` is early-access gated, so this task ships a
deterministic black-box lifecycle test plus a manual checklist; eval
cases are a recorded follow-up).

This is a verification task: the test exercises code that already
exists, so there is no RED phase. If any step fails, that is a real
defect in an earlier task — stop and report it; do not patch around
it here.

- [ ] **Step 1: Write the black-box lifecycle test**

Create `plugins/newton/tests/e2e-lifecycle.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPTS = new URL('../scripts/', import.meta.url).pathname;

function run(script: string, args: string[]): string {
  return execFileSync(process.execPath, [join(SCRIPTS, script), ...args], { encoding: 'utf8' });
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
```

- [ ] **Step 2: Run the e2e test**

Run: `node --test plugins/newton/tests/e2e-lifecycle.test.ts`
Expected: PASS (3 tests). A failure here is a defect in Tasks 1–6 —
stop and report which assertion failed.

- [ ] **Step 3: Run the full gates**

Run: `make validate`
Expected: `All manifests valid.`

Run: `make test`
Expected: PASS, coverage ≥ 95% lines and functions for every file
under `plugins/newton/scripts/lib/`. Paste the coverage table into
your completion report.

- [ ] **Step 4: Manual install checklist (report, do not skip)**

These mutate live Claude Code state, so run them and report results
rather than asserting in tests:

1. `claude plugin marketplace update ai-marketplace` — picks up the
   0.2.0 manifest.
2. `claude plugin install newton` (or `claude plugin update newton` if
   already installed) — expect success.
3. `claude plugin list` — newton 0.2.0 with skills `brainstorm`,
   `plan`, `work` (and no `planning-stub`).
4. In a scratch Claude Code session: invoke `newton:brainstorm` and
   confirm the skill loads; after several tool calls, note whether
   the context-monitor systemMessage appears (hook payload
   field-name adaptation happens in Task 7's contract if not).

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/tests/e2e-lifecycle.test.ts
git commit -m "$(cat <<'EOF'
test: add black-box e2e lifecycle test for newton CLIs

Full status lifecycle, failure cascade + resume, and lint gate,
exercised via child-process CLI calls only.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
