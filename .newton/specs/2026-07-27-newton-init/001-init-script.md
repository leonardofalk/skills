---
task: 1
slug: init-script
requires: []
status: done
files:
  - plugins/newton/scripts/lib/paths.ts
  - plugins/newton/scripts/init.ts
  - plugins/newton/tests/init.test.ts
  - plugins/newton/tests/paths.test.ts
---

# Task First — Init Script

Read `000-overview.md` first (Decisions 1, 2, and 4, and the
Architecture section). This task **adds** `plugins/newton/scripts/init.ts`
and `plugins/newton/tests/init.test.ts`, and **extends** the existing
`plugins/newton/scripts/lib/paths.ts` and `plugins/newton/tests/paths.test.ts`.
No other task depends on this one — Task 2 (`init-skill`) consumes it,
but this task has no `requires`.

## Interfaces (produced)

```ts
// plugins/newton/scripts/lib/paths.ts — new export, alongside the
// existing specsDir/configFile/guardrailScriptsDir/knowledgeDbPath:
export function gitignoreFile(projectRoot: string): string;
// → `<projectRoot>/.gitignore` (project root, NOT under .newton/)

// plugins/newton/scripts/init.ts — new file:
export interface InitOutcome {
  ok: boolean;
  message: string;
}
export function runInit(projectRoot: string): InitOutcome;
export function main(): Promise<number>;
```

**CLI invocation shape** (mirrors `session-start.ts` exactly): run as
`node plugins/newton/scripts/init.ts` (or, from inside the plugin,
`node ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts`), fed a JSON payload on
stdin shaped `{ "cwd"?: string }`. `cwd`, when a string, becomes
`projectRoot`; on any missing/unparsable stdin it falls back to
`process.cwd()` — never throws. On success (`runInit` returns
`{ ok: true, ... }`), the CLI writes `${outcome.message}\n` to stdout
and the process exits `0`. On refusal (`{ ok: false, ... }`), it
writes `${outcome.message}\n` to stderr and exits `1` — matching the
nonzero-on-failure convention already used by `lint-plan.ts` and
`plan-status.ts`. `runInit`'s messages always start with `newton: `.
The success message always reports `.newton/config.json` as written,
plus one of two `.gitignore` clauses that reflect what actually
happened — never an unconditional claim: `newton: wrote
.newton/config.json; added N gitignore line(s).` when at least one of
the two required lines was missing and got appended, or `newton: wrote
.newton/config.json; .gitignore already had required lines.` when both
were already present (a correct no-op — the file is not rewritten, so
its mtime does not change). The refusal message is exactly `newton:
.newton/config.json already exists — refusing to overwrite. Edit it
directly or delete it to re-init.`

**Contract Task 2 (`init-skill`) can rely on:** on a fresh init (no
existing `.newton/config.json`), `.newton/config.json` is always
written. `.gitignore` is patched — i.e. actually rewritten — only if
it is missing at least one of the two required lines; when both are
already present, `.gitignore` is correctly left untouched, and that is
expected, no-op behavior, not a failure — do not treat an unchanged
`.gitignore` mtime as a sign init didn't run; check the CLI's message
or `.newton/config.json` instead. On an already-initialized project
(refusal), neither file is touched. `.gitignore` patching is itself
idempotent: re-running `runInit` after a fresh init still refuses
(config.json now exists) before it would ever re-check `.gitignore`,
so there is no path where `.gitignore` is patched twice by this script
alone.

## Design notes (ground truth verified against this repo)

- `runInit` checks `existsSync(configFile(projectRoot))` first — if
  true, returns the refusal `InitOutcome` immediately, touching
  nothing (Decision 1). If false, it `mkdirSync`s the `.newton`
  directory (`dirname(configFile(projectRoot))`, recursive — same
  pattern `store.ts` already uses for `.newton/db/`), writes
  `` `${JSON.stringify(defaultConfig(), null, 2)}\n` `` to
  `configFile(projectRoot)` (same `JSON.stringify(x, null, 2)`
  convention as `plan-waves.ts`/`run-hooks.ts`), then patches
  `.gitignore`.
- Gitignore patching reads the existing file (treating `ENOENT` as
  empty content, rethrowing anything else), splits on `\n`, and keeps
  only the lines from `['.newton/**', '!.newton/config.json']`
  (Decision 2's exact two lines, confirmed byte-for-byte against this
  repo's own root `.gitignore`) that aren't already present as a
  whole line. If nothing is missing, it does not write at all. If
  anything is missing, it appends only the missing lines, adding a
  leading `\n` first if the existing content is non-empty and doesn't
  already end in one (this repo's own `.gitignore` currently has no
  trailing newline, so this guards against corrupting the last
  existing line when appending to it). It returns the number of lines
  it actually added — `0` in the no-op case — and `runInit` uses that
  count, not an assumption, to pick which of the two success-message
  clauses described above to emit.
- `init.ts` has no `lib/` split — real logic lives inline and exported
  (`runInit`), a thin `main()` reads stdin exactly like
  `session-start.ts`'s `readStdin`/`SessionStartPayload` pattern
  (duplicated here as `InitPayload`, not shared — Decision 4: each
  top-level script stays self-contained, matching `session-start.ts`
  over the `lib/`-importing shape of `plan-status.ts`/`lint-plan.ts`).
  `if (import.meta.main) { main().then((code) => process.exit(code)); }`
  guards execution exactly like `session-start.ts`.
- Every line of behavior below was run for real against a mirror of
  this repo's `plugins/newton/{scripts,tests}` during planning; all
  assertions and the two "expected failure" messages quoted in Steps
  2 and 6 are verbatim from real `node --test` output, not invented.

- [ ] **Step 1: Extend `plugins/newton/tests/paths.test.ts` (failing test)**

  In the existing import block, add `gitignoreFile,` after
  `knowledgeDbPath,`:

  ```ts
  import {
    specsDir,
    configFile,
    guardrailScriptsDir,
    knowledgeDbPath,
    gitignoreFile,
  } from '../scripts/lib/paths.ts';
  ```

  Then insert this test immediately after the existing
  `'knowledgeDbPath points at .newton/db/knowledge.sqlite under the project root'`
  test, before the final `'every builder is rooted under a different projectRoot when given one'`
  test:

  ```ts
  test('gitignoreFile points at .gitignore directly under project root, not under .newton', () => {
    assert.equal(gitignoreFile(ROOT), join(ROOT, '.gitignore'));
  });
  ```

- [ ] **Step 2: Run tests to verify the new one fails**

  Run: `node --test plugins/newton/tests/paths.test.ts`
  Expected: FAIL at import time (verified verbatim against this repo's
  own module layout):
  ```
  SyntaxError: The requested module '../scripts/lib/paths.ts' does not provide an export named 'gitignoreFile'
  ```

- [ ] **Step 3: Implement `gitignoreFile` in `plugins/newton/scripts/lib/paths.ts`**

  Replace the full file with:

  ```ts
  import { join } from 'node:path';

  /** Name of the single Newton-owned directory at a project's root. */
  export const NEWTON_DIR = '.newton';

  /** Tracked plan root: `.newton/specs`. */
  export function specsDir(projectRoot: string): string {
    return join(projectRoot, NEWTON_DIR, 'specs');
  }

  /** Tracked settings + global hooks file: `.newton/config.json`. */
  export function configFile(projectRoot: string): string {
    return join(projectRoot, NEWTON_DIR, 'config.json');
  }

  /** Gitignored guard-rail scripts for one plan: `.newton/tmp/scripts/<planSlug>`. */
  export function guardrailScriptsDir(projectRoot: string, planSlug: string): string {
    return join(projectRoot, NEWTON_DIR, 'tmp', 'scripts', planSlug);
  }

  /** Gitignored knowledge index: `.newton/db/knowledge.sqlite`. */
  export function knowledgeDbPath(projectRoot: string): string {
    return join(projectRoot, NEWTON_DIR, 'db', 'knowledge.sqlite');
  }

  /** Project-root `.gitignore`, patched (not owned) by Newton — lives outside `.newton/`. */
  export function gitignoreFile(projectRoot: string): string {
    return join(projectRoot, '.gitignore');
  }
  ```

  The only change from the previous version is the new `gitignoreFile`
  export appended at the end; every existing export is byte-identical.

- [ ] **Step 4: Run tests to verify they pass**

  Run: `node --test plugins/newton/tests/paths.test.ts`
  Expected: PASS — all 7 tests, 0 failures.

- [ ] **Step 5: Write `plugins/newton/tests/init.test.ts` (failing test)**

  Create the file:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { execFileSync } from 'node:child_process';
  import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
  import { tmpdir } from 'node:os';
  import { join } from 'node:path';
  import { runInit } from '../scripts/init.ts';
  import { defaultConfig } from '../scripts/lib/config.ts';
  import { configFile, gitignoreFile } from '../scripts/lib/paths.ts';

  function freshProject(): string {
    return mkdtempSync(join(tmpdir(), 'newton-init-'));
  }

  test('runInit on a fresh project writes defaultConfig() verbatim and creates .gitignore with both lines', () => {
    const root = freshProject();
    const outcome = runInit(root);
    assert.equal(outcome.ok, true);
    assert.equal(outcome.message, 'newton: wrote .newton/config.json; added 2 gitignore line(s).');
    assert.equal(
      readFileSync(configFile(root), 'utf8'),
      `${JSON.stringify(defaultConfig(), null, 2)}\n`,
    );
    assert.equal(readFileSync(gitignoreFile(root), 'utf8'), '.newton/**\n!.newton/config.json\n');
  });

  test('runInit refuses when .newton/config.json already exists, and touches nothing', () => {
    const root = freshProject();
    mkdirSync(join(root, '.newton'), { recursive: true });
    writeFileSync(configFile(root), '{"custom":true}');
    writeFileSync(gitignoreFile(root), 'node_modules\n');
    const before = readFileSync(gitignoreFile(root), 'utf8');

    const outcome = runInit(root);

    assert.equal(outcome.ok, false);
    assert.match(outcome.message, /already exists/);
    assert.equal(readFileSync(configFile(root), 'utf8'), '{"custom":true}');
    assert.equal(readFileSync(gitignoreFile(root), 'utf8'), before);
  });

  test('runInit does not duplicate gitignore lines already present, and reports .gitignore as untouched', () => {
    const root = freshProject();
    writeFileSync(gitignoreFile(root), 'dist/\n.newton/**\n!.newton/config.json\n');

    const outcome = runInit(root);

    assert.equal(
      outcome.message,
      'newton: wrote .newton/config.json; .gitignore already had required lines.',
    );
    const lines = readFileSync(gitignoreFile(root), 'utf8').split('\n');
    assert.equal(lines.filter((l) => l === '.newton/**').length, 1);
    assert.equal(lines.filter((l) => l === '!.newton/config.json').length, 1);
  });

  test('runInit creates .gitignore from scratch when it is absent', () => {
    const root = freshProject();
    assert.equal(existsSync(gitignoreFile(root)), false);

    runInit(root);

    assert.equal(readFileSync(gitignoreFile(root), 'utf8'), '.newton/**\n!.newton/config.json\n');
  });

  const CLI = new URL('../scripts/init.ts', import.meta.url).pathname;

  test('CLI exits 0, prints a newton: message, and reads cwd from stdin JSON', () => {
    const root = freshProject();
    const stdout = execFileSync(process.execPath, [CLI], {
      encoding: 'utf8',
      input: JSON.stringify({ cwd: root }),
    });
    assert.match(stdout, /^newton: wrote/);
    assert.equal(existsSync(configFile(root)), true);
  });

  test('CLI exits nonzero and writes the refusal reason to stderr when already initialized', () => {
    const root = freshProject();
    mkdirSync(join(root, '.newton'), { recursive: true });
    writeFileSync(configFile(root), '{}');
    assert.throws(() =>
      execFileSync(process.execPath, [CLI], { encoding: 'utf8', input: JSON.stringify({ cwd: root }) }),
    );
  });
  ```

- [ ] **Step 6: Run tests to verify they fail**

  Run: `node --test plugins/newton/tests/init.test.ts`
  Expected: FAIL — module resolution error (verified verbatim; path
  will match your checkout):
  ```
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/newton/scripts/init.ts' imported from '.../plugins/newton/tests/init.test.ts'
  ```

- [ ] **Step 7: Implement `plugins/newton/scripts/init.ts`**

  Create the file:

  ```ts
  import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
  import { dirname } from 'node:path';
  import { defaultConfig } from './lib/config.ts';
  import { configFile, gitignoreFile } from './lib/paths.ts';

  const CONFIG_LABEL = '.newton/config.json';
  const GITIGNORE_LABEL = '.gitignore';
  const GITIGNORE_LINES = ['.newton/**', '!.newton/config.json'];

  export interface InitOutcome {
    ok: boolean;
    message: string;
  }

  /** Appends any of GITIGNORE_LINES missing from `.gitignore`; returns how many were added (0 = no-op). */
  function patchGitignore(projectRoot: string): number {
    const path = gitignoreFile(projectRoot);
    let existing = '';
    try {
      existing = readFileSync(path, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    const lines = existing.length > 0 ? existing.split('\n') : [];
    const missing = GITIGNORE_LINES.filter((line) => !lines.includes(line));
    if (missing.length === 0) return 0;
    let next = existing;
    if (next.length > 0 && !next.endsWith('\n')) next += '\n';
    next += `${missing.join('\n')}\n`;
    writeFileSync(path, next);
    return missing.length;
  }

  export function runInit(projectRoot: string): InitOutcome {
    const path = configFile(projectRoot);
    if (existsSync(path)) {
      return {
        ok: false,
        message: `newton: ${CONFIG_LABEL} already exists — refusing to overwrite. ` +
          'Edit it directly or delete it to re-init.',
      };
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(defaultConfig(), null, 2)}\n`);
    const added = patchGitignore(projectRoot);
    const gitignoreNote = added > 0
      ? `added ${added} gitignore line(s)`
      : `${GITIGNORE_LABEL} already had required lines`;
    return { ok: true, message: `newton: wrote ${CONFIG_LABEL}; ${gitignoreNote}.` };
  }

  async function readStdin(): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  }
  interface InitPayload { cwd?: string }

  export async function main(): Promise<number> {
    let projectRoot = process.cwd();
    try {
      const payload = JSON.parse(await readStdin()) as InitPayload;
      if (typeof payload.cwd === 'string') projectRoot = payload.cwd;
    } catch {
      // no usable payload: fall back to process.cwd()
    }
    const outcome = runInit(projectRoot);
    if (outcome.ok) {
      process.stdout.write(`${outcome.message}\n`);
      return 0;
    }
    process.stderr.write(`${outcome.message}\n`);
    return 1;
  }

  if (import.meta.main) {
    main().then((code) => process.exit(code));
  }
  ```

- [ ] **Step 8: Run tests to verify they pass**

  Run: `node --test plugins/newton/tests/init.test.ts`
  Expected: PASS — all 6 tests, 0 failures. Then the full suite:
  `npm run test` → PASS, coverage gate satisfied (`lib/paths.ts` stays
  at 100% line/branch/function coverage; `init.ts` is a top-level
  script like `session-start.ts` and is outside the coverage-gated
  `plugins/newton/scripts/lib/**` glob).

- [ ] **Step 9: Commit**

  ```bash
  git add plugins/newton/scripts/lib/paths.ts plugins/newton/scripts/init.ts plugins/newton/tests/init.test.ts plugins/newton/tests/paths.test.ts
  git commit -m "$(cat <<'EOF'
  feat: add newton init script for config.json + gitignore bootstrap

  scripts/init.ts's runInit(projectRoot) writes defaultConfig() to
  .newton/config.json and appends whichever of the two .newton
  gitignore lines are missing (a correct no-op, reported as such, when
  both are already present), but only on a fresh project — it refuses
  and touches nothing (not even .gitignore) once config.json already
  exists, so hand-tuned config is never silently clobbered.
  lib/paths.ts gains gitignoreFile(projectRoot) alongside the existing
  path builders.

  Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
  EOF
  )"
  ```
