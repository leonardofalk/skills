---
task: 6
slug: hook-runner
requires: [2, 3, 7]
status: done
files:
  - plugins/newton/scripts/lib/hook-runner.ts
  - plugins/newton/scripts/run-hooks.ts
  - plugins/newton/tests/hook-runner.test.ts
---

# Task Six — Hook Runner

Read `000-overview.md` first.

## Interfaces

**Ground truth from task 2 (`hook-schema`) and task 3 (`config-json`)
— both merged by the time this task runs (wave order 2, 3 precede
6):**

Task 2's `types.ts` rewrite adds only:

```ts
export interface HookEntry { uses: string; continue_on_error: boolean; check?: string }
export interface PhaseHooks {
  before_plan: HookEntry[]; after_plan: HookEntry[]; before_work: HookEntry[]; after_work: HookEntry[];
}
```

`OverviewFrontmatter` (pre-existing in `types.ts`, its `hooks:
PhaseHooks` field reference unchanged by task 2) is exported from
`types.ts` too. `types.ts` does **not** export
`HOOK_POINTS`/`HookPoint` — task 2's own `plan.ts` rewrite (its
Step 4) declares `HOOK_POINTS`/`HookPoint` as a local, unexported
const/type inside `plan.ts`, and task 3's `config.ts` independently
declares its own private, unexported `HOOK_POINTS` too. This task
follows that same pattern: `hook-runner.ts` declares its own
`HOOK_POINTS`/`HookPoint` (exported from `hook-runner.ts` itself, not
from `types.ts`) rather than importing them.

`plugins/newton/scripts/lib/config.ts` exports `NewtonConfig` (its
`hooks` field, `PhaseHooks` shape) and
`loadConfig(projectRoot: string): NewtonConfig` (JSON now; ENOENT
still returns `defaultConfig()`).

**A plain script cannot invoke Claude Code's Skill tool — only the
orchestrating skill session can.** So `hook-runner.ts` merges tiers
and executes every `script:` entry itself (child process,
stdout+stderr+exit code captured); every `skill:` entry is returned
**unexecuted**, in sequence position, so the calling skill (task 9)
invokes it via its own Skill tool call.

`plugins/newton/scripts/lib/hook-runner.ts` exports:

```ts
export const HOOK_POINTS = ['before_plan', 'after_plan', 'before_work', 'after_work'] as const;
export type HookPoint = (typeof HOOK_POINTS)[number];
export type Tier = 'global' | 'plan';
export type HookKind = 'script' | 'skill';

export interface MergedHook {
  uses: string; tier: Tier; kind: HookKind; target: string; continue_on_error: boolean;
}
export interface HookResult {
  uses: string; tier: Tier; kind: HookKind; executed: boolean;
  exitCode?: number; stdout?: string; stderr?: string;
}
export interface RunHooksResult {
  point: HookPoint; aborted: boolean;
  abortedAt?: { uses: string; tier: Tier; exitCode: number };
  results: HookResult[];
}

export function parseUses(uses: string): { kind: HookKind; target: string };
export function mergeHooks(point: HookPoint, config: NewtonConfig, overview: OverviewFrontmatter): MergedHook[];
export function runHooks(point: HookPoint, config: NewtonConfig, overview: OverviewFrontmatter, cwd: string): RunHooksResult;
```

`HookEntry.check` (task 2's optional guard-rail regeneration field) is
intentionally dropped by `MergedHook`/`mergeHooks` above: hook merge
and execution logic never inspects or acts on `check` — only task 4's
`guardrails.ts` reads it to regenerate a missing script. Task 2's own
note that `check` is "consumed by task 4's `guardrails.ts` and task
6's `hook-runner.ts`" is imprecise as applied to this task; this
task's `MergedHook` correctly omits the field.

**Gating rule (exact):** `runHooks` walks the merged list in order. A
`skill:` entry is pushed as `{ executed: false }`, loop continues —
skills never gate. A `script:` entry runs via `spawnSync(target, {
cwd, shell: true, encoding: 'utf8' })`, pushed with `executed: true`
plus exit code/stdout/stderr. If `point` starts with `before_` and
that exit code is non-zero, `runHooks` returns immediately with
`aborted: true` and `abortedAt` naming the entry — later entries
(script or skill) are never reached, never appear in `results`.
`after_*` never aborts: a failing script's result is recorded and the
walk continues regardless.

`plugins/newton/scripts/run-hooks.ts` — CLI:

```
usage: run-hooks.ts <plan-dir> <point> [--root <project-root>]
```

`<point>` must be one of `HOOK_POINTS`. Loads `NewtonConfig` via
`loadConfig(root)` (default `root` = `process.cwd()`) and the plan's
`OverviewFrontmatter` via `loadPlanDir(planDir).overview`, calls
`runHooks(point, config, overview, root)`, and writes the
`RunHooksResult` as pretty JSON to stdout:

```json
{
  "point": "before_plan",
  "aborted": false,
  "results": [
    { "uses": "script:printf hi", "tier": "global", "kind": "script", "executed": true, "exitCode": 0, "stdout": "hi", "stderr": "" },
    { "uses": "skill:newton:pre-check", "tier": "plan", "kind": "skill", "executed": false }
  ]
}
```

On abort, `abortedAt` is present and stderr also gets
`run-hooks: <point> aborted — <tier> hook "<uses>" exited
<exitCode>\n<capturedStderr>\n` — the failing hook's own captured
stderr (the last entry in `results`) is appended after the
name/tier/exit-code line, never silently dropped — exit `1`. A
malformed plan dir/config throws
`PlanValidationError`/`ConfigError`, printed to stderr, exit `1`. Bad
usage (missing `<plan-dir>`/`<point>`, unknown `<point>`, dangling
`--root`) writes the usage line, exit `2`. Else exit `0`.
`main(argv: string[]): number` is exported for testing (matches
`lint-plan.ts`); `if (import.meta.main)
process.exit(main(process.argv.slice(2)));` at the bottom.

**Task 9 contract:** call `run-hooks.ts <plan-dir> <point>`; exit `1`
aborts the phase now, surfacing the stderr line; else parse stdout
JSON and walk `results` in order — each `kind: "skill"` entry
(`executed` always `false`) is invoked via the skill's own Skill tool
call using `target` as the skill name, in that position; `kind:
"script"` entries need no further action beyond folding `stdout` into
phase context for `before_*`.

## Steps

- [ ] **Step 1: Write the failing test.**

  Create `plugins/newton/tests/hook-runner.test.ts`:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
  import { tmpdir } from 'node:os';
  import { join } from 'node:path';
  import { mergeHooks, runHooks } from '../scripts/lib/hook-runner.ts';
  import { defaultConfig } from '../scripts/lib/config.ts';
  import { main } from '../scripts/run-hooks.ts';
  import type { NewtonConfig } from '../scripts/lib/config.ts';
  import type { OverviewFrontmatter, PhaseHooks } from '../scripts/lib/types.ts';

  const EMPTY: PhaseHooks = { before_plan: [], after_plan: [], before_work: [], after_work: [] };

  function overview(hooks: Partial<PhaseHooks> = {}): OverviewFrontmatter {
    return { plan: 'fixture', created: '2026-07-19', status: 'ready', tasks: 1, hooks: { ...EMPTY, ...hooks }, prerequisites: [] };
  }
  function config(hooks: Partial<PhaseHooks> = {}): NewtonConfig {
    return { ...defaultConfig(), hooks: { ...EMPTY, ...hooks } };
  }

  test('mergeHooks orders global hooks before plan hooks and splits "uses" into kind/target', () => {
    const cfg = config({ before_plan: [{ uses: 'script:printf g', continue_on_error: false }] });
    const ov = overview({ before_plan: [{ uses: 'skill:newton:report', continue_on_error: false }] });
    assert.deepEqual(mergeHooks('before_plan', cfg, ov), [
      { uses: 'script:printf g', tier: 'global', kind: 'script', target: 'printf g', continue_on_error: false },
      { uses: 'skill:newton:report', tier: 'plan', kind: 'skill', target: 'newton:report', continue_on_error: false },
    ]);
  });

  test('runHooks executes a real passing script: entry and captures stdout/exit code', () => {
    const cfg = config({ before_work: [{ uses: 'script:printf started', continue_on_error: false }] });
    const result = runHooks('before_work', cfg, overview(), process.cwd());
    assert.equal(result.aborted, false);
    assert.deepEqual(result.results, [
      { uses: 'script:printf started', tier: 'global', kind: 'script', executed: true, exitCode: 0, stdout: 'started', stderr: '' },
    ]);
  });

  test('runHooks aborts a before_* point on the first failing script: entry, skipping later entries', () => {
    const cfg = config({ before_plan: [
      { uses: 'script:exit 3', continue_on_error: false },
      { uses: 'script:printf never', continue_on_error: false },
    ] });
    const result = runHooks('before_plan', cfg, overview(), process.cwd());
    assert.equal(result.aborted, true);
    assert.deepEqual(result.abortedAt, { uses: 'script:exit 3', tier: 'global', exitCode: 3 });
    assert.equal(result.results.length, 1);
  });

  test('runHooks never aborts an after_* point even when a script: entry fails', () => {
    const cfg = config({ after_plan: [{ uses: 'script:exit 5', continue_on_error: false }] });
    const result = runHooks('after_plan', cfg, overview(), process.cwd());
    assert.equal(result.aborted, false);
    assert.equal(result.results[0].exitCode, 5);
  });

  test('runHooks returns skill: entries unexecuted, in merged order, without gating', () => {
    const cfg = config({ before_work: [{ uses: 'skill:newton:pre-check', continue_on_error: false }] });
    const ov = overview({ before_work: [{ uses: 'script:printf ok', continue_on_error: false }] });
    const result = runHooks('before_work', cfg, ov, process.cwd());
    assert.deepEqual(result.results.map((r) => [r.tier, r.kind, r.executed]), [
      ['global', 'skill', false], ['plan', 'script', true],
    ]);
  });

  function fixtureRoot(hooksJson: object, overviewHooksYaml: string): { root: string; planDir: string } {
    const root = mkdtempSync(join(tmpdir(), 'newton-run-hooks-'));
    mkdirSync(join(root, '.newton'), { recursive: true });
    writeFileSync(join(root, '.newton', 'config.json'), JSON.stringify({ hooks: hooksJson }));
    const planDir = join(root, 'plan');
    mkdirSync(planDir, { recursive: true });
    writeFileSync(join(planDir, '000-overview.md'),
      `---\nplan: fixture\ncreated: 2026-07-19\nstatus: ready\ntasks: 1\n${overviewHooksYaml}prerequisites: []\n---\n\n# Fixture\n`);
    return { root, planDir };
  }

  function capture(stream: 'stdout' | 'stderr', fn: () => number): { code: number; text: string } {
    let text = '';
    const orig = process[stream].write.bind(process[stream]);
    process[stream].write = ((chunk: string) => { text += chunk; return true; }) as typeof orig;
    try { return { code: fn(), text }; } finally { process[stream].write = orig; }
  }

  test('run-hooks CLI merges global config.json hooks before plan overview hooks and exits 0', () => {
    const { root, planDir } = fixtureRoot(
      { before_plan: [{ uses: 'script:printf global-say', continue_on_error: false }], after_plan: [], before_work: [], after_work: [] },
      'hooks:\n  before_plan:\n    - uses: script:printf plan-say\n',
    );
    const { code, text } = capture('stdout', () => main([planDir, 'before_plan', '--root', root]));
    assert.equal(code, 0);
    const result = JSON.parse(text);
    assert.deepEqual(result.results.map((r: { tier: string; stdout: string }) => [r.tier, r.stdout]), [
      ['global', 'global-say'], ['plan', 'plan-say'],
    ]);
  });

  test('run-hooks CLI exits 1 and names the failing hook when a before_* script fails', () => {
    const { planDir, root } = fixtureRoot(
      { before_plan: [{ uses: 'script:exit 9', continue_on_error: false }], after_plan: [], before_work: [], after_work: [] }, '',
    );
    const { code, text } = capture('stderr', () => main([planDir, 'before_plan', '--root', root]));
    assert.equal(code, 1);
    assert.match(text, /before_plan aborted — global hook "script:exit 9" exited 9/);
  });

  test('run-hooks CLI rejects missing arguments with usage and exit 2', () => {
    assert.equal(main(['some-dir']), 2);
  });
  ```

- [ ] **Step 2: Run it — it must fail (neither module exists yet).**

  ```bash
  node --test plugins/newton/tests/hook-runner.test.ts
  ```

  Expected: exits non-zero, printing
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../plugins/newton/scripts/lib/hook-runner.ts'` followed by:

  ```
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/hook-runner.ts`.**

  ```ts
  import { spawnSync } from 'node:child_process';
  import type { HookEntry, OverviewFrontmatter } from './types.ts';
  import type { NewtonConfig } from './config.ts';

  export const HOOK_POINTS = ['before_plan', 'after_plan', 'before_work', 'after_work'] as const;
  export type HookPoint = (typeof HOOK_POINTS)[number];
  export type Tier = 'global' | 'plan';
  export type HookKind = 'script' | 'skill';

  export interface MergedHook {
    uses: string; tier: Tier; kind: HookKind; target: string; continue_on_error: boolean;
  }
  export interface HookResult {
    uses: string; tier: Tier; kind: HookKind; executed: boolean;
    exitCode?: number; stdout?: string; stderr?: string;
  }
  export interface RunHooksResult {
    point: HookPoint; aborted: boolean;
    abortedAt?: { uses: string; tier: Tier; exitCode: number };
    results: HookResult[];
  }

  export function parseUses(uses: string): { kind: HookKind; target: string } {
    const sep = uses.indexOf(':');
    const kind = uses.slice(0, sep);
    const target = uses.slice(sep + 1);
    if (kind !== 'script' && kind !== 'skill') {
      throw new Error(`hook-runner: unknown hook kind "${kind}" in "${uses}"`);
    }
    return { kind, target };
  }

  export function mergeHooks(point: HookPoint, config: NewtonConfig, overview: OverviewFrontmatter): MergedHook[] {
    const tiered: Array<[HookEntry, Tier]> = [
      ...config.hooks[point].map((e): [HookEntry, Tier] => [e, 'global']),
      ...overview.hooks[point].map((e): [HookEntry, Tier] => [e, 'plan']),
    ];
    return tiered.map(([entry, tier]) => {
      const { kind, target } = parseUses(entry.uses);
      return { uses: entry.uses, tier, kind, target, continue_on_error: entry.continue_on_error };
    });
  }

  export function runHooks(point: HookPoint, config: NewtonConfig, overview: OverviewFrontmatter, cwd: string): RunHooksResult {
    const merged = mergeHooks(point, config, overview);
    const gates = point.startsWith('before_');
    const results: HookResult[] = [];
    for (const hook of merged) {
      if (hook.kind === 'skill') {
        results.push({ uses: hook.uses, tier: hook.tier, kind: 'skill', executed: false });
        continue;
      }
      const proc = spawnSync(hook.target, { cwd, shell: true, encoding: 'utf8' });
      const exitCode = proc.status ?? 1;
      results.push({ uses: hook.uses, tier: hook.tier, kind: 'script', executed: true, exitCode, stdout: proc.stdout, stderr: proc.stderr });
      if (gates && exitCode !== 0) {
        return { point, aborted: true, abortedAt: { uses: hook.uses, tier: hook.tier, exitCode }, results };
      }
    }
    return { point, aborted: false, results };
  }
  ```

- [ ] **Step 4: Implement `plugins/newton/scripts/run-hooks.ts`.**

  ```ts
  import { loadPlanDir, PlanValidationError } from './lib/plan.ts';
  import { loadConfig, ConfigError } from './lib/config.ts';
  import { runHooks, HOOK_POINTS, type HookPoint } from './lib/hook-runner.ts';

  const USAGE = 'usage: run-hooks.ts <plan-dir> <point> [--root <project-root>]\n';

  function isHookPoint(v: string): v is HookPoint {
    return (HOOK_POINTS as readonly string[]).includes(v);
  }

  export function main(argv: string[]): number {
    let root = process.cwd();
    const positional: string[] = [];
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--root') {
        const value = argv[i + 1];
        if (value === undefined) { process.stderr.write(USAGE); return 2; }
        root = value;
        i += 1;
      } else {
        positional.push(argv[i]);
      }
    }
    const [dir, point, ...extra] = positional;
    if (dir === undefined || point === undefined || extra.length > 0 || !isHookPoint(point)) {
      process.stderr.write(USAGE);
      return 2;
    }
    try {
      const plan = loadPlanDir(dir);
      const config = loadConfig(root);
      const result = runHooks(point, config, plan.overview, root);
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      if (result.aborted && result.abortedAt) {
        const failing = result.results[result.results.length - 1];
        process.stderr.write(
          `run-hooks: ${point} aborted — ${result.abortedAt.tier} hook "${result.abortedAt.uses}" exited ${result.abortedAt.exitCode}\n${failing.stderr ?? ''}`,
        );
        return 1;
      }
      return 0;
    } catch (e) {
      if (e instanceof PlanValidationError || e instanceof ConfigError) {
        process.stderr.write(`${e.message}\n`);
        return 1;
      }
      throw e;
    }
  }

  if (import.meta.main) process.exit(main(process.argv.slice(2)));
  ```

- [ ] **Step 5: Run it again — it must pass.**

  ```bash
  node --test plugins/newton/tests/hook-runner.test.ts
  ```

  Expected TAP summary:

  ```
  ℹ tests 8
  ℹ pass 8
  ℹ fail 0
  ```

- [ ] **Step 6: Run the full suite to confirm nothing else broke.**

  `requires: [2, 3, 7]` (not just `[2, 3]`) specifically so this step
  is safe: task 3 changed `KnowledgeConfig` in a way that leaves
  `indexer.test.ts` red until task 7 rewrites `indexer.ts`. Without
  the dependency on 7, this step's `fail 0` expectation would be
  flaky under wave-parallel dispatch.

  ```bash
  node --test plugins/newton/tests/*.test.ts 2>&1 | tail -5
  ```

  Expected: the final summary shows `fail 0`.

- [ ] **Step 7: Commit.**

  ```bash
  git add plugins/newton/scripts/lib/hook-runner.ts \
    plugins/newton/scripts/run-hooks.ts \
    plugins/newton/tests/hook-runner.test.ts
  git commit -m "feat: add two-tier hook merge/execution runner and run-hooks.ts CLI"
  ```
