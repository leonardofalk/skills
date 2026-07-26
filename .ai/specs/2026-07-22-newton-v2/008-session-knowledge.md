---
task: 8
slug: session-knowledge
requires: [3, 7]
status: done
files:
  - plugins/newton/hooks/hooks.json
  - plugins/newton/scripts/session-start.ts
  - plugins/newton/scripts/recall.ts
  - plugins/newton/tests/session-start.test.ts
  - plugins/newton/tests/recall.test.ts
---

# Task Eight — Session Knowledge

Read `000-overview.md` first.

## Interfaces

Consumed unchanged: `loadConfig(projectRoot): NewtonConfig` (task 3;
`knowledge.auto_recall: "phase" | "prompt" | "off"` default
`"phase"`; `knowledge.default_top_k` default `8`); `reindex(store,
projectRoot, knowledge): ReindexSummary` (task 7, `lib/indexer.ts`,
`{ scanned, added, updated, unchanged, removed, skipped: Array<{
path, reason }> }`); `knowledgeDbPath(projectRoot)` (task 7,
`lib/paths.ts` → `.newton/db/knowledge.sqlite`); `openStore(dbPath):
Store`; `searchChunks(store, query, topK, kind?): SearchHit[]`
(`SearchHit = { entityId, path, startLine, endLine, snippet,
score }`); `extractFrontmatter(markdown): { data, body, yamlText }`.

Produced, for task 9 (`skills-update`) to wire into skill flows:

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/session-start.ts
```

A `SessionStart` hook: reads stdin JSON (`{ cwd?: string, ... }`),
reindexes `payload.cwd` (or `process.cwd()` if empty/malformed/no
`cwd`), writes one digest to stdout, e.g. `newton: reindexed 3
file(s) — 1 added, 0 updated, 2 unchanged, 0 removed.`, plus one
`newton: skipped <path> — <reason>` line per skipped entry.
**Always exits 0** — on failure it instead prints `newton:
session-start reindex failed, index left as-is (<message>)`.

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/recall.ts <plan-dir> <before_plan|before_work> [project-root]
```

Invoked by a skill (task 9) at `before_plan`/`before_work`
(`<plan-dir>` = the plan's `.newton/specs/<slug>` dir). Reads
`<plan-dir>/000-overview.md`'s `## Goal` section (or its first 500
chars with no such heading) as a search-query seed, runs it through
`searchChunks`, prints up to `default_top_k` hits as `newton:
relevant knowledge context (before_plan) —` then one `- <path>:
<startLine>-<endLine> <snippet>` bullet per hit, for the hook-runner
(task 6) to capture into the phase's prompt context (decision 8).
Exits 0 whether or not anything is printed; exits 1 only on a usage
error or a propagated read/search failure — unlike
`session-start.ts`, it carries no "never block" contract.

**`auto_recall`, precisely:** `recall.ts` runs only at a phase
boundary; it skips entirely (no query, no store, exit 0) only when
`auto_recall === "off"`. Both `"phase"` (default) and `"prompt"`
recall identically here — `"prompt"` names a future, out-of-scope
`UserPromptSubmit`-triggered *additional* recall path (overview
Non-Goals/Follow-ups), not a "recall less/differently here" setting.
`recall.ts` has no branch keyed on `"prompt"` vs `"phase"`; that
wiring, if built, is a separate future CLI/hook entry.

## Steps

- [ ] **Step 1: Write the failing test for `session-start.ts`.**

  Create `plugins/newton/tests/session-start.test.ts`:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { execFileSync } from 'node:child_process';
  import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
  import { tmpdir } from 'node:os';
  import { join } from 'node:path';
  import { formatDigest, runSessionStart } from '../scripts/session-start.ts';
  import type { ReindexSummary } from '../scripts/lib/indexer.ts';

  test('formatDigest summarizes counts, with a skipped line only when something was skipped', () => {
    const empty: ReindexSummary = { scanned: 0, added: 0, updated: 0, unchanged: 0, removed: 0, skipped: [] };
    assert.equal(formatDigest(empty), 'newton: reindexed 0 file(s) — 0 added, 0 updated, 0 unchanged, 0 removed.');

    const withSkips: ReindexSummary = { scanned: 5, added: 2, updated: 1, unchanged: 2, removed: 0, skipped: [{ path: 'big.bin', reason: 'binary' }] };
    assert.equal(
      formatDigest(withSkips),
      'newton: reindexed 5 file(s) — 2 added, 1 updated, 2 unchanged, 0 removed.\nnewton: skipped big.bin — binary',
    );
  });

  test('runSessionStart reindexes normally, and never throws when config.json is malformed', () => {
    const root = mkdtempSync(join(tmpdir(), 'newton-session-start-'));
    mkdirSync(join(root, 'src'), { recursive: true });
    writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n');
    assert.equal(runSessionStart(root), 'newton: reindexed 1 file(s) — 1 added, 0 updated, 0 unchanged, 0 removed.');

    const badRoot = mkdtempSync(join(tmpdir(), 'newton-session-start-'));
    mkdirSync(join(badRoot, '.newton'), { recursive: true });
    writeFileSync(join(badRoot, '.newton', 'config.json'), '{ not valid json');
    assert.doesNotThrow(() => runSessionStart(badRoot));
    assert.match(runSessionStart(badRoot), /^newton: session-start reindex failed, index left as-is \(/);
  });

  const CLI = new URL('../scripts/session-start.ts', import.meta.url).pathname;

  test('CLI always exits 0 (real subprocess) and prints a digest, valid payload or not', () => {
    const root = mkdtempSync(join(tmpdir(), 'newton-session-start-cli-'));
    writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n');
    for (const input of [JSON.stringify({ cwd: root }), '', 'not json', '{}']) {
      const stdout = execFileSync(process.execPath, [CLI], { encoding: 'utf8', input }); // throws on non-zero exit
      assert.match(stdout, /^newton: reindexed \d+ file\(s\)/);
    }
  });
  ```

- [ ] **Step 2: Run it — it must fail (module does not exist yet).**

  ```bash
  node --test plugins/newton/tests/session-start.test.ts
  ```

  Expected: `Error [ERR_MODULE_NOT_FOUND]` for
  `scripts/session-start.ts`, TAP summary:

  ```
  ℹ tests 3
  ℹ pass 0
  ℹ fail 3
  ```

- [ ] **Step 3: Implement `plugins/newton/scripts/session-start.ts`.**

  ```ts
  import { loadConfig } from './lib/config.ts';
  import { openStore } from './lib/store.ts';
  import { reindex, type ReindexSummary } from './lib/indexer.ts';
  import { knowledgeDbPath } from './lib/paths.ts';

  export function formatDigest(summary: ReindexSummary): string {
    const lines = [
      `newton: reindexed ${summary.scanned} file(s) — ${summary.added} added, ` +
        `${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.removed} removed.`,
    ];
    for (const skip of summary.skipped) {
      lines.push(`newton: skipped ${skip.path} — ${skip.reason}`);
    }
    return lines.join('\n');
  }

  export function runSessionStart(projectRoot: string): string {
    try {
      const config = loadConfig(projectRoot);
      const store = openStore(knowledgeDbPath(projectRoot));
      try {
        return formatDigest(reindex(store, projectRoot, config.knowledge));
      } finally {
        store.close();
      }
    } catch (e) {
      return `newton: session-start reindex failed, index left as-is (${(e as Error).message})`;
    }
  }

  async function readStdin(): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  }
  interface SessionStartPayload { cwd?: string }

  export async function main(): Promise<number> {
    let projectRoot = process.cwd();
    try {
      const payload = JSON.parse(await readStdin()) as SessionStartPayload;
      if (typeof payload.cwd === 'string') projectRoot = payload.cwd;
    } catch {
      // no usable payload: fall back to process.cwd()
    }
    process.stdout.write(`${runSessionStart(projectRoot)}\n`);
    return 0;
  }

  if (import.meta.main) {
    main().then((code) => process.exit(code));
  }
  ```

- [ ] **Step 4: Run it again — it must pass.**

  ```bash
  node --test plugins/newton/tests/session-start.test.ts
  ```

  Expected TAP summary:

  ```
  ℹ tests 3
  ℹ pass 3
  ℹ fail 0
  ```

- [ ] **Step 5: Write the failing test for `recall.ts`.**

  Create `plugins/newton/tests/recall.test.ts`:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
  import { tmpdir } from 'node:os';
  import { join } from 'node:path';
  import { openStore } from '../scripts/lib/store.ts';
  import { reindex } from '../scripts/lib/indexer.ts';
  import { defaultConfig } from '../scripts/lib/config.ts';
  import { knowledgeDbPath } from '../scripts/lib/paths.ts';
  import { extractQuerySeed, formatRecall, runRecall, main } from '../scripts/recall.ts';

  function makeFixture(): { root: string; planDir: string } {
    const root = mkdtempSync(join(tmpdir(), 'newton-recall-'));
    mkdirSync(join(root, 'src'), { recursive: true });
    writeFileSync(
      join(root, 'src', 'healthz.ts'),
      'export function checkDatabaseConnectivity(): boolean {\n  return true;\n}\n',
    );
    const store = openStore(knowledgeDbPath(root));
    reindex(store, root, defaultConfig().knowledge);
    store.close();

    const planDir = join(root, '.newton', 'specs', '2026-07-21-healthz-endpoint');
    mkdirSync(planDir, { recursive: true });
    writeFileSync(
      join(planDir, '000-overview.md'),
      '---\nplan: healthz-endpoint\n---\n\n## Goal\n\nAdd database connectivity checks to a healthz endpoint.\n',
    );
    return { root, planDir };
  }

  test('extractQuerySeed uses only the Goal section when present, else the first 500 chars', () => {
    const withGoal = '## Goal\n\nAdd database connectivity checks to a healthz endpoint.\n\n' +
      '## Non-Goals\n\nSomething else entirely unrelated to the goal text here.\n';
    const seed = extractQuerySeed(withGoal);
    assert.match(seed, /database/);
    assert.match(seed, /connectivity/);
    assert.doesNotMatch(seed, /unrelated/);

    const noHeading = 'Some plain text about database connectivity without any Goal heading at all here.';
    assert.match(extractQuerySeed(noHeading), /database/);
  });

  test('formatRecall renders one labeled bullet per hit, or an empty string for zero hits', () => {
    assert.equal(formatRecall('before_plan', []), '');
    const hits = [{ path: 'src/healthz.ts', startLine: 1, endLine: 3, snippet: 'export [checkDatabaseConnectivity]' }] as any;
    assert.equal(
      formatRecall('before_plan', hits),
      'newton: relevant knowledge context (before_plan) —\n- src/healthz.ts:1-3 export [checkDatabaseConnectivity]',
    );
  });

  test('runRecall: "off" skips entirely; "phase" (default) and "prompt" both recall identically', () => {
    const off = makeFixture();
    writeFileSync(join(off.root, '.newton', 'config.json'), JSON.stringify({ knowledge: { auto_recall: 'off' } }));
    assert.equal(runRecall(off.root, off.planDir, 'before_plan'), '');

    const phase = makeFixture();
    const phaseOutput = runRecall(phase.root, phase.planDir, 'before_plan');
    assert.match(phaseOutput, /^newton: relevant knowledge context \(before_plan\) —/);
    assert.match(phaseOutput, /healthz\.ts/);

    const prompt = makeFixture();
    writeFileSync(join(prompt.root, '.newton', 'config.json'), JSON.stringify({ knowledge: { auto_recall: 'prompt' } }));
    assert.match(runRecall(prompt.root, prompt.planDir, 'before_work'), /healthz\.ts/);
  });

  test('main returns 1 for missing arguments or an unknown phase point', () => {
    assert.equal(main([]), 1);
    const { planDir } = makeFixture();
    assert.equal(main([planDir, 'before_lunch']), 1);
  });

  test('main returns 0 when the query seed has no significant words to search with', () => {
    const root = mkdtempSync(join(tmpdir(), 'newton-recall-empty-'));
    const planDir = join(root, '.newton', 'specs', 'empty-plan');
    mkdirSync(planDir, { recursive: true });
    writeFileSync(join(planDir, '000-overview.md'), '---\nplan: empty-plan\n---\n\n## Goal\n\nxyz\n');
    assert.equal(main([planDir, 'before_plan', root]), 0);
  });
  ```

- [ ] **Step 6: Run it — it must fail (module does not exist yet).**

  ```bash
  node --test plugins/newton/tests/recall.test.ts
  ```

  Expected: `Error [ERR_MODULE_NOT_FOUND]` for `scripts/recall.ts`,
  TAP summary:

  ```
  ℹ tests 5
  ℹ pass 0
  ℹ fail 5
  ```

- [ ] **Step 7: Implement `plugins/newton/scripts/recall.ts`.**

  ```ts
  import { readFileSync } from 'node:fs';
  import { join } from 'node:path';
  import { loadConfig } from './lib/config.ts';
  import { openStore } from './lib/store.ts';
  import { searchChunks, type SearchHit } from './lib/search.ts';
  import { extractFrontmatter } from './lib/frontmatter.ts';
  import { knowledgeDbPath } from './lib/paths.ts';

  export const PHASE_POINTS = ['before_plan', 'before_work'] as const;
  export type PhasePoint = (typeof PHASE_POINTS)[number];

  export function extractQuerySeed(overviewBody: string): string {
    const goalMatch = overviewBody.match(/##\s*Goal\s*\n+([\s\S]*?)(?:\n##\s|\n*$)/i);
    const text = goalMatch ? goalMatch[1] : overviewBody.slice(0, 500);
    const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 4);
    return [...new Set(words)].slice(0, 12).join(' OR ');
  }

  export function formatRecall(phase: PhasePoint, hits: SearchHit[]): string {
    if (hits.length === 0) return '';
    const bullets = hits.map((h) => `- ${h.path}:${h.startLine}-${h.endLine} ${h.snippet}`);
    return [`newton: relevant knowledge context (${phase}) —`, ...bullets].join('\n');
  }

  export function runRecall(projectRoot: string, planDir: string, phase: PhasePoint): string {
    const config = loadConfig(projectRoot);
    if (config.knowledge.auto_recall === 'off') return '';
    const overviewPath = join(planDir, '000-overview.md');
    let raw: string;
    try {
      raw = readFileSync(overviewPath, 'utf8');
    } catch (e) {
      return `newton: recall skipped, cannot read ${overviewPath} (${(e as Error).message})`;
    }
    const query = extractQuerySeed(extractFrontmatter(raw).body);
    if (query.length === 0) return '';
    const store = openStore(knowledgeDbPath(projectRoot));
    try {
      return formatRecall(phase, searchChunks(store, query, config.knowledge.default_top_k));
    } finally {
      store.close();
    }
  }

  export function main(argv: string[]): number {
    const [planDir, phase, projectRootArg] = argv;
    if (planDir === undefined || phase === undefined) {
      console.error('usage: recall.ts <plan-dir> <before_plan|before_work> [project-root]');
      return 1;
    }
    if (!(PHASE_POINTS as readonly string[]).includes(phase)) {
      console.error(`recall.ts: unknown phase point "${phase}" — expected before_plan or before_work`);
      return 1;
    }
    try {
      const output = runRecall(projectRootArg ?? process.cwd(), planDir, phase as PhasePoint);
      if (output.length > 0) console.log(output);
      return 0;
    } catch (e) {
      console.error(`recall.ts: ${(e as Error).message}`);
      return 1;
    }
  }

  if (import.meta.main) {
    process.exitCode = main(process.argv.slice(2));
  }
  ```

- [ ] **Step 8: Run it again — it must pass.**

  ```bash
  node --test plugins/newton/tests/recall.test.ts
  ```

  Expected TAP summary:

  ```
  ℹ tests 5
  ℹ pass 5
  ℹ fail 0
  ```

- [ ] **Step 9: Add the `SessionStart` hook entry.**

  Add a `SessionStart` sibling to `PostToolUse` (unchanged), same
  `{ matcher, hooks: [{ type: 'command', command }] }` shape. Full
  resulting file:

  ```json
  {
    "hooks": {
      "PostToolUse": [
        { "matcher": "*", "hooks": [{ "type": "command", "command": "node ${CLAUDE_PLUGIN_ROOT}/scripts/context-estimate.ts" }] }
      ],
      "SessionStart": [
        { "matcher": "*", "hooks": [{ "type": "command", "command": "node ${CLAUDE_PLUGIN_ROOT}/scripts/session-start.ts" }] }
      ]
    }
  }
  ```

- [ ] **Step 10: Run the full suite to confirm nothing else broke.**

  ```bash
  node --test plugins/newton/tests/*.test.ts 2>&1 | tail -5
  ```

  Expected: the final summary shows `fail 0`.

- [ ] **Step 11: Commit.**

  ```bash
  git add plugins/newton/hooks/hooks.json plugins/newton/scripts/session-start.ts plugins/newton/scripts/recall.ts plugins/newton/tests/session-start.test.ts plugins/newton/tests/recall.test.ts
  git commit -m "feat: reindex+digest at session start, phase-boundary knowledge recall"
  ```
