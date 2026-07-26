---
task: 7
slug: indexer-globs
requires: [1, 3]
status: done
files:
  - plugins/newton/scripts/lib/indexer.ts
  - plugins/newton/scripts/reindex.ts
  - plugins/newton/scripts/mcp-server.ts
  - plugins/newton/tests/indexer.test.ts
  - plugins/newton/tests/reindex-cli.test.ts
  - plugins/newton/tests/mcp-server.test.ts
---

# Task Seven — Indexer Globs

Read `000-overview.md` first (Decisions 10, 11, 12). This task only
touches the six files above — `lib/paths.ts` (Task 1) and
`lib/config.ts` (Task 3) are prerequisites, already merged.

## Interfaces

Exports from Task 1's `lib/paths.ts` this task imports (confirmed
against Task 1's actual declared names — see `001-paths-layout.md`'s
Interfaces section):

```ts
export function specsDir(projectRoot: string): string; // join(projectRoot, '.newton', 'specs')
export function knowledgeDbPath(projectRoot: string): string; // join(projectRoot, '.newton', 'db', 'knowledge.sqlite')
```

`SPECS_PREFIX` is not a `paths.ts` export — `specsDir()` returns an
absolute filesystem path, but this task's glob/relative-path logic
needs a posix relative prefix instead. It is declared locally in
`indexer.ts`:

```ts
const SPECS_PREFIX = '.newton/specs/'; // relative, posix, trailing slash
```

Assumed shape from Task 3's `lib/config.ts`:

```ts
export interface KnowledgeConfig {
  include: string[];
  exclude: string[];
  chunk_lines: number;
  chunk_overlap: number;
  default_top_k: number;
  auto_recall: 'phase' | 'prompt' | 'off';
}
```

New/changed `indexer.ts` internals:

```ts
function walkFiles(root: string): string[]; // excludeDirs param removed
function isIncluded(relPath: string, knowledge: KnowledgeConfig): boolean;
function candidatePaths(projectRoot: string, knowledge: KnowledgeConfig, onlyPaths: string[]): string[];
```

`reindex()`'s public signature is unchanged. **Decision 11 exemption
is unconditional**: `candidatePaths()` admits every path under
`SPECS_PREFIX` regardless of `include`/`exclude`; only paths outside
it are filtered through `isIncluded()`. Chunk indexing obeys globs,
the plan-graph walk never does.

- [ ] **Step 1: Extend the three test files (RED)**

In `plugins/newton/tests/indexer.test.ts`:

1. Add `getFile` to the existing `store.ts` import (currently
   `openStore, getEntity, getRelations, countEntities, countChunks,
   getMeta, planEntityId, taskEntityId, fileEntityId`).
2. In `fixtureRoot()`, replace every occurrence of `'.ai', 'specs'`
   with `'.newton', 'specs'` (6 occurrences: two `mkdirSync` calls
   and four `writeFileSync` path joins for the `demo` and `broken`
   plan dirs).
3. Replace every occurrence of `join(root, '.newton', 'knowledge.db')`
   (6 occurrences, one per existing test) with
   `join(root, '.newton', 'db', 'knowledge.sqlite')`.
4. Append these two tests at the end of the file:

```ts
test('excluding **/*.md still parses .newton/specs plans into plan:/task: entities (decision 11 exemption)', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  const base = defaultConfig().knowledge;
  const knowledge = { ...base, exclude: [...base.exclude, '**/*.md'] };

  reindex(store, root, knowledge);

  assert.notEqual(getEntity(store, planEntityId('demo')), undefined);
  assert.notEqual(getEntity(store, taskEntityId('demo', 1)), undefined);
  assert.deepEqual(getRelations(store, planEntityId('demo'), 'has_task'), [
    { src: 'plan:demo', relation: 'has_task', dst: 'task:demo:1' },
  ]);
  store.close();
});

test('a plain file matched by exclude is never chunked or entity-tracked', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'db', 'knowledge.sqlite'));
  const base = defaultConfig().knowledge;
  const knowledge = { ...base, exclude: [...base.exclude, 'src/a.ts'] };

  reindex(store, root, knowledge);

  assert.equal(getFile(store, 'src/a.ts'), undefined);
  assert.equal(getEntity(store, fileEntityId('src/a.ts')), undefined);
  store.close();
});
```

In `plugins/newton/tests/reindex-cli.test.ts`, replace every
occurrence of `join(root, '.newton', 'knowledge.db')` (2
occurrences) with `join(root, '.newton', 'db', 'knowledge.sqlite')`.

In `plugins/newton/tests/mcp-server.test.ts`:

1. Add `existsSync` to the existing `node:fs` import (currently
   `mkdtempSync, writeFileSync, mkdirSync`). `join` is already
   imported from `node:path`.
2. Append this test at the end of the file:

```ts
test('createServer opens the SQLite database at .newton/db/knowledge.sqlite (decision 12)', () => {
  const root = fixtureRoot();
  const server = createServer(root);
  assert.equal(existsSync(join(root, '.newton', 'db', 'knowledge.sqlite')), true);
  server.close();
});
```

- [ ] **Step 2: Run all three test files to verify they fail**

Run: `node --test plugins/newton/tests/indexer.test.ts plugins/newton/tests/reindex-cli.test.ts plugins/newton/tests/mcp-server.test.ts`

Expected: FAIL, across all three files. Task 3 already changed
`KnowledgeConfig` to `include`/`exclude`, but this task's
`indexer.ts` hasn't been touched yet — `candidatePaths()` still does
`for (const root of knowledge.roots)`, and `knowledge.roots` is now
`undefined`, so every `reindex()` call throws `TypeError:
knowledge.roots is not iterable`. This hits every test in
`indexer.test.ts`. In `reindex-cli.test.ts`, `runReindexCli`'s
`try/catch` turns that throw into `return 1`, so
`assert.equal(code, 0)` fails instead of a raw crash. In
`mcp-server.test.ts` only the new test fails (plain `false` vs
`true`), because `openStore` still targets the old
`.newton/knowledge.db` path.

- [ ] **Step 3: Replace `plugins/newton/scripts/lib/indexer.ts` with**

```ts
import { readFileSync, statSync, readdirSync, existsSync } from 'node:fs';
import type { Dirent, Stats } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { createHash } from 'node:crypto';
import type { KnowledgeConfig } from './config.ts';
import { extractFrontmatter } from './frontmatter.ts';
import { loadPlanDir, PlanValidationError } from './plan.ts';
import { chunkText } from './chunk.ts';
import { specsDir } from './paths.ts';
import {
  type Store, getFile, upsertFile, deleteFile, listFilePaths, replaceChunks,
  upsertEntity, deletePlanAndTasks, replaceRelationsFrom, setMeta,
  fileEntityId, planEntityId, taskEntityId,
} from './store.ts';

const MAX_FILE_BYTES = 1_000_000;
const SPECS_PREFIX = '.newton/specs/'; // relative, posix, trailing slash — indexer-local; paths.ts builds absolute paths only

export interface ReindexSummary {
  scanned: number;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  skipped: Array<{ path: string; reason: string }>;
}

function isBinary(buf: Buffer): boolean {
  return buf.includes(0);
}

function hashOf(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function walkFiles(root: string): string[] {
  const out: string[] = [];
  const stack: string[] = [root];
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        stack.push(join(dir, entry.name));
      } else if (entry.isFile()) {
        out.push(join(dir, entry.name));
      }
    }
  }
  return out;
}

function toPosixRelative(root: string, fullPath: string): string {
  return fullPath.slice(root.length + 1).split('\\').join('/');
}

function specPlanDirName(relPath: string): string | null {
  if (!relPath.startsWith(SPECS_PREFIX)) return null;
  const rest = relPath.slice(SPECS_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash === -1 || !rest.endsWith('.md')) return null;
  return rest.slice(0, slash);
}

function isIncluded(relPath: string, knowledge: KnowledgeConfig): boolean {
  const included = knowledge.include.some((p) => matchesGlob(relPath, p));
  const excluded = knowledge.exclude.some((p) => matchesGlob(relPath, p));
  return included && !excluded;
}

function candidatePaths(projectRoot: string, knowledge: KnowledgeConfig, onlyPaths: string[]): string[] {
  if (onlyPaths.length > 0) return Array.from(new Set(onlyPaths));
  const all: string[] = [];
  for (const full of walkFiles(projectRoot)) {
    const relPath = toPosixRelative(projectRoot, full);
    // Decision 11: .newton/specs/** is always a candidate; only paths
    // outside it obey include/exclude.
    if (relPath.startsWith(SPECS_PREFIX) || isIncluded(relPath, knowledge)) {
      all.push(relPath);
    }
  }
  return Array.from(new Set(all));
}

function reprocessPlanDir(
  store: Store,
  projectRoot: string,
  dirName: string,
  knowledge: KnowledgeConfig,
  summary: ReindexSummary,
): void {
  const absDir = join(specsDir(projectRoot), dirName);
  const relPrefix = `${SPECS_PREFIX}${dirName}/`;
  if (!existsSync(absDir)) {
    summary.skipped.push({
      path: `${SPECS_PREFIX}${dirName}`,
      reason: 'plan directory removed; its plan/task graph entities were not automatically cleaned up (known v1 limitation)',
    });
    return;
  }
  try {
    const plan = loadPlanDir(absDir);
    const slug = plan.overview.plan;
    deletePlanAndTasks(store, slug);

    const overviewPath = `${relPrefix}${plan.overviewFile}`;
    const overviewBody = extractFrontmatter(plan.overviewContent).body;
    upsertEntity(store, { id: planEntityId(slug), kind: 'plan', label: slug, path: overviewPath });
    replaceChunks(
      store,
      overviewPath,
      chunkText(overviewBody, knowledge.chunk_lines, knowledge.chunk_overlap).map((c) => ({
        entityId: planEntityId(slug), path: overviewPath, startLine: c.startLine, endLine: c.endLine, content: c.text,
      })),
    );

    const taskIds: string[] = [];
    for (const t of plan.tasks) {
      const id = taskEntityId(slug, t.frontmatter.task);
      const taskPath = `${relPrefix}${t.file}`;
      taskIds.push(id);
      upsertEntity(store, { id, kind: 'task', label: t.frontmatter.slug, path: taskPath });
      replaceChunks(
        store,
        taskPath,
        chunkText(t.body, knowledge.chunk_lines, knowledge.chunk_overlap).map((c) => ({
          entityId: id, path: taskPath, startLine: c.startLine, endLine: c.endLine, content: c.text,
        })),
      );
      replaceRelationsFrom(store, id, 'requires', t.frontmatter.requires.map((n) => taskEntityId(slug, n)));
      replaceRelationsFrom(store, id, 'touches', t.frontmatter.files.map((f) => fileEntityId(f)));
    }
    replaceRelationsFrom(store, planEntityId(slug), 'has_task', taskIds);
  } catch (e) {
    const reason = e instanceof PlanValidationError ? e.issues.join('; ') : (e as Error).message;
    summary.skipped.push({ path: `${SPECS_PREFIX}${dirName}`, reason: `spec parse failed, indexed as plain text: ${reason}` });
    for (const name of readdirSync(absDir).filter((n) => n.endsWith('.md'))) {
      const relPath = `${relPrefix}${name}`;
      const content = readFileSync(join(absDir, name), 'utf8');
      replaceChunks(
        store,
        relPath,
        chunkText(content, knowledge.chunk_lines, knowledge.chunk_overlap).map((c) => ({
          entityId: fileEntityId(relPath), path: relPath, startLine: c.startLine, endLine: c.endLine, content: c.text,
        })),
      );
      upsertEntity(store, { id: fileEntityId(relPath), kind: 'file', label: relPath, path: relPath });
    }
  }
}

export function reindex(
  store: Store,
  projectRoot: string,
  knowledge: KnowledgeConfig,
  onlyPaths: string[] = [],
): ReindexSummary {
  const summary: ReindexSummary = { scanned: 0, added: 0, updated: 0, unchanged: 0, removed: 0, skipped: [] };
  const seen = new Set<string>();
  const dirtyPlanDirs = new Set<string>();
  const targeted = onlyPaths.length > 0;

  for (const relPath of candidatePaths(projectRoot, knowledge, onlyPaths)) {
    const fullPath = join(projectRoot, relPath);
    let stat: Stats;
    try {
      stat = statSync(fullPath);
    } catch {
      if (getFile(store, relPath) !== undefined) {
        const planDir = specPlanDirName(relPath);
        if (planDir !== null) dirtyPlanDirs.add(planDir);
        deleteFile(store, relPath);
        summary.removed += 1;
      }
      continue;
    }
    seen.add(relPath);
    summary.scanned += 1;
    const existing = getFile(store, relPath);
    if (existing !== undefined && existing.mtimeMs === stat.mtimeMs) {
      summary.unchanged += 1;
      continue;
    }

    const buf = readFileSync(fullPath);
    if (buf.length > MAX_FILE_BYTES) {
      summary.skipped.push({ path: relPath, reason: `file exceeds ${MAX_FILE_BYTES}-byte limit` });
      continue;
    }
    if (isBinary(buf)) {
      summary.skipped.push({ path: relPath, reason: 'binary file' });
      continue;
    }
    const content = buf.toString('utf8');
    const hash = hashOf(content);
    const planDir = specPlanDirName(relPath);
    const kind = planDir !== null ? 'spec' : 'source';

    if (existing !== undefined && existing.hash === hash) {
      upsertFile(store, { path: relPath, mtimeMs: stat.mtimeMs, hash, kind });
      summary.unchanged += 1;
      continue;
    }

    upsertFile(store, { path: relPath, mtimeMs: stat.mtimeMs, hash, kind });
    if (existing === undefined) summary.added += 1; else summary.updated += 1;

    if (kind === 'source') {
      replaceChunks(
        store,
        relPath,
        chunkText(content, knowledge.chunk_lines, knowledge.chunk_overlap).map((c) => ({
          entityId: fileEntityId(relPath), path: relPath, startLine: c.startLine, endLine: c.endLine, content: c.text,
        })),
      );
      upsertEntity(store, { id: fileEntityId(relPath), kind: 'file', label: relPath, path: relPath });
    } else {
      dirtyPlanDirs.add(planDir as string);
    }
  }

  if (!targeted) {
    for (const path of listFilePaths(store)) {
      if (seen.has(path)) continue;
      const planDir = specPlanDirName(path);
      if (planDir !== null) dirtyPlanDirs.add(planDir);
      deleteFile(store, path);
      summary.removed += 1;
    }
  }

  for (const dirName of dirtyPlanDirs) {
    reprocessPlanDir(store, projectRoot, dirName, knowledge, summary);
  }

  setMeta(store, 'last_indexed_at', new Date().toISOString());
  return summary;
}
```

- [ ] **Step 4: Replace `plugins/newton/scripts/reindex.ts` with**

```ts
import { loadConfig } from './lib/config.ts';
import { openStore } from './lib/store.ts';
import { reindex } from './lib/indexer.ts';
import { knowledgeDbPath } from './lib/paths.ts';

export function runReindexCli(projectRoot: string): number {
  try {
    const config = loadConfig(projectRoot);
    const store = openStore(knowledgeDbPath(projectRoot));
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

- [ ] **Step 5: Edit `plugins/newton/scripts/mcp-server.ts`**

Replace `import { join } from 'node:path';` with
`import { knowledgeDbPath } from './lib/paths.ts';` (`join` is used nowhere
else in the file). Replace
`const store = openStore(join(projectRoot, '.newton', 'knowledge.db'));`
inside `createServer()` with
`const store = openStore(knowledgeDbPath(projectRoot));`. No other line changes.

- [ ] **Step 6: Run all six touched test files to verify they pass**

Run: `node --test plugins/newton/tests/indexer.test.ts plugins/newton/tests/reindex-cli.test.ts plugins/newton/tests/mcp-server.test.ts`
Expected: PASS — all tests, 0 failures. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 7: Commit**

```bash
git add plugins/newton/scripts/lib/indexer.ts plugins/newton/scripts/reindex.ts plugins/newton/scripts/mcp-server.ts plugins/newton/tests/indexer.test.ts plugins/newton/tests/reindex-cli.test.ts plugins/newton/tests/mcp-server.test.ts
git commit -m "$(cat <<'EOF'
feat: switch indexer corpus control to include/exclude globs

matchesGlob replaces directory-name exclude_dirs walking; .newton/specs
plan-graph parsing stays unconditional while chunk indexing of plain
files obeys the new globs. DB path moves to .newton/db/knowledge.sqlite.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```
