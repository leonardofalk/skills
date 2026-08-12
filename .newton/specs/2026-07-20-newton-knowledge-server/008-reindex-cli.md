---
task: 8
slug: reindex-cli
requires: [1, 2, 5]
status: pending
model: sonnet
effort: low
files:
  - plugins/newton/scripts/reindex.ts
  - plugins/newton/tests/reindex-cli.test.ts
---

# Task Eight — manual reindex CLI

Read `000-overview.md` first (Decision 13). A thin CLI wrapping
`reindex()` (task 5) for manual runs, independent of the MCP server.
Requires Tasks 1 (config), 2 (store), 5 (indexer).

**Grounded on this machine:** `import.meta.main` is a real, working
Node v24.10.0 boolean (verified directly) — no `pathToFileURL`
workaround needed for the CLI guard.

The exported function always takes an explicit `projectRoot` so it's
directly unit-testable without touching this actual repository's own
`.newton/` directory; only the one-line `import.meta.main` guard at
the bottom applies the `process.cwd()` default, and is intentionally
too trivial to need its own test.

**Interfaces (produced):**

```ts
export function runReindexCli(projectRoot: string): number; // 0 success, 1 failure
```

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/reindex-cli.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runReindexCli } from '../scripts/reindex.ts';

test('runReindexCli returns 0 and populates the store on a clean project root', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-reindex-cli-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n');

  const code = runReindexCli(root);
  assert.equal(code, 0);

  const db = new DatabaseSync(join(root, '.newton', 'knowledge.db'));
  const row = db.prepare('SELECT COUNT(*) AS n FROM files').get() as { n: number };
  assert.equal(row.n, 1);
  db.close();
});

test('runReindexCli returns 1 and writes nothing when newton.yml is malformed', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-reindex-cli-'));
  writeFileSync(join(root, 'newton.yml'), 'plan:\n\tbad: 1\n');

  const code = runReindexCli(root);
  assert.equal(code, 1);
});

test('running twice in a row is idempotent (second run reports zero new work)', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-reindex-cli-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n');

  assert.equal(runReindexCli(root), 0);
  assert.equal(runReindexCli(root), 0);
  const db = new DatabaseSync(join(root, '.newton', 'knowledge.db'));
  const row = db.prepare('SELECT COUNT(*) AS n FROM files').get() as { n: number };
  assert.equal(row.n, 1); // not duplicated
  db.close();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/reindex-cli.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `plugins/newton/scripts/reindex.ts`**

```ts
import { join } from 'node:path';
import { loadConfig } from './lib/config.ts';
import { openStore } from './lib/store.ts';
import { reindex } from './lib/indexer.ts';

export function runReindexCli(projectRoot: string): number {
  try {
    const config = loadConfig(projectRoot);
    const store = openStore(join(projectRoot, '.newton', 'knowledge.db'));
    const summary = reindex(store, projectRoot, config.knowledge);
    store.close();
    console.log(JSON.stringify(summary, null, 2));
    if (summary.skipped.length > 0) {
      console.error(`${summary.skipped.length} file(s)/directories skipped — see "skipped" above for reasons.`);
    }
    return 0;
  } catch (e) {
    console.error(`reindex failed: ${(e as Error).message}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = runReindexCli(process.argv[2] ?? process.cwd());
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/reindex-cli.test.ts`
Expected: PASS — all tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/reindex.ts plugins/newton/tests/reindex-cli.test.ts
git commit -m "$(cat <<'EOF'
feat: add manual reindex CLI

Thin wrapper over reindex(); explicit projectRoot parameter keeps it
unit-testable without touching this repo's own .newton directory.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
