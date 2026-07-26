---
task: 1
slug: paths-layout
requires: []
status: done
files:
  - plugins/newton/scripts/lib/paths.ts
  - plugins/newton/tests/paths.test.ts
  - .gitignore
  - .newton/specs/.gitkeep
---

# Task One — Paths Layout

Read `000-overview.md` first.

## Interfaces

`plugins/newton/scripts/lib/paths.ts` is the single source of truth
for every `.newton/`-relative path. It exports:

```ts
export const NEWTON_DIR = '.newton';

export function specsDir(projectRoot: string): string;
// -> join(projectRoot, '.newton', 'specs')

export function configFile(projectRoot: string): string;
// -> join(projectRoot, '.newton', 'config.json')

export function guardrailScriptsDir(projectRoot: string, planSlug: string): string;
// -> join(projectRoot, '.newton', 'tmp', 'scripts', planSlug)

export function knowledgeDbPath(projectRoot: string): string;
// -> join(projectRoot, '.newton', 'db', 'knowledge.sqlite')
```

Every builder takes `projectRoot` explicitly — no hidden `cwd`
reads, mirroring the existing `openStore(join(projectRoot, ...))`
call style in `reindex.ts`/`mcp-server.ts` (this task does not edit
either file — that rewiring is task 7).

Downstream tasks import these exact names:

- Task 3 (`config-json`) imports `configFile` in `lib/config.ts`.
- Task 4 (`guardrail-lifecycle`) imports `guardrailScriptsDir` in
  `lib/guardrails.ts`.
- Task 5 (`specs-root`) imports `specsDir` in `lib/prerequisites.ts`
  and the plan CLIs' default-root fallback.
- Task 7 (`indexer-globs`) imports `knowledgeDbPath` in
  `reindex.ts`/`mcp-server.ts`, replacing their current
  `join(projectRoot, '.newton', 'knowledge.db')` literal.

No other module is touched by this task.

## Steps

- [ ] **Step 1: Write the failing test.**

  Create `plugins/newton/tests/paths.test.ts`:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { join } from 'node:path';
  import {
    specsDir,
    configFile,
    guardrailScriptsDir,
    knowledgeDbPath,
  } from '../scripts/lib/paths.ts';

  const ROOT = '/repo';

  test('specsDir points at .newton/specs under the project root', () => {
    assert.equal(specsDir(ROOT), join(ROOT, '.newton', 'specs'));
  });

  test('configFile points at .newton/config.json under the project root', () => {
    assert.equal(configFile(ROOT), join(ROOT, '.newton', 'config.json'));
  });

  test('guardrailScriptsDir namespaces guard rails under the plan slug', () => {
    assert.equal(
      guardrailScriptsDir(ROOT, 'healthz-endpoint'),
      join(ROOT, '.newton', 'tmp', 'scripts', 'healthz-endpoint'),
    );
  });

  test('guardrailScriptsDir uses a different directory per plan slug', () => {
    assert.notEqual(guardrailScriptsDir(ROOT, 'plan-a'), guardrailScriptsDir(ROOT, 'plan-b'));
  });

  test('knowledgeDbPath points at .newton/db/knowledge.sqlite under the project root', () => {
    assert.equal(knowledgeDbPath(ROOT), join(ROOT, '.newton', 'db', 'knowledge.sqlite'));
  });

  test('every builder is rooted under a different projectRoot when given one', () => {
    assert.equal(specsDir('/a'), join('/a', '.newton', 'specs'));
    assert.equal(specsDir('/b'), join('/b', '.newton', 'specs'));
    assert.notEqual(specsDir('/a'), specsDir('/b'));
  });
  ```

- [ ] **Step 2: Run it — it must fail (module does not exist yet).**

  ```bash
  node --test plugins/newton/tests/paths.test.ts
  ```

  Expected: the process exits non-zero and prints
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../plugins/newton/scripts/lib/paths.ts'` followed by a TAP
  summary ending in:

  ```
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/paths.ts`.**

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
  ```

- [ ] **Step 4: Run it again — it must pass.**

  ```bash
  node --test plugins/newton/tests/paths.test.ts
  ```

  Expected TAP summary:

  ```
  ℹ tests 6
  ℹ pass 6
  ℹ fail 0
  ```

  (Six `✔` lines precede it, one per `test(...)` block above; exact
  per-test durations vary and are not part of the pass/fail
  contract.)

- [ ] **Step 5: Swap the `.gitignore` line.**

  Current `.gitignore`:

  ```
  # AI
  .claude/settings.local.json
  CLAUDE.local.md
  /.newton/
  ```

  Replace the `/.newton/` line with two lines so `.newton/specs/`
  and `.newton/config.json` become trackable while runtime output
  stays ignored:

  ```
  # AI
  .claude/settings.local.json
  CLAUDE.local.md
  .newton/tmp/
  .newton/db/
  ```

- [ ] **Step 6: Scaffold the tracked specs directory.**

  Git does not track empty directories, so add a placeholder:

  ```bash
  mkdir -p .newton/specs
  touch .newton/specs/.gitkeep
  ```

  Verify it is now seen as a trackable, non-ignored path:

  ```bash
  git check-ignore -v .newton/specs/.gitkeep
  ```

  Expected: no output and exit code `1` (not ignored — `.gitkeep`
  matches neither `.newton/tmp/` nor `.newton/db/`).

  Note: `.newton/knowledge.db`, the pre-existing runtime database
  file, is not covered by either new `.gitignore` line (it sits
  directly under `.newton/`, not under `.newton/db/`) and may now
  show as untracked in `git status`. Leave it alone — moving/
  deleting it is task 7's `indexer-globs` scope (new DB path in
  `reindex.ts`/`mcp-server.ts`), not this task's. Do not `git add`
  it below.

- [ ] **Step 7: Run the full suite to confirm nothing else broke.**

  ```bash
  node --test plugins/newton/tests/*.test.ts 2>&1 | tail -5
  ```

  Expected: the final summary shows `fail 0`.

- [ ] **Step 8: Commit.**

  ```bash
  git add plugins/newton/scripts/lib/paths.ts \
    plugins/newton/tests/paths.test.ts \
    .gitignore \
    .newton/specs/.gitkeep
  git commit -m "feat: add .newton path builders and track .newton/specs"
  ```
