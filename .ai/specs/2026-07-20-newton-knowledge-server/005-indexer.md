---
task: 5
slug: indexer
requires: [1, 2]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/scripts/lib/chunk.ts
  - plugins/newton/scripts/lib/indexer.ts
  - plugins/newton/tests/chunk.test.ts
  - plugins/newton/tests/indexer.test.ts
---

# Task Five — chunker and filesystem indexer

Read `000-overview.md` first (chunking Decision 8, staleness Decision
10, error handling for broken spec dirs). Requires Task 1
(`knowledge` config) and Task 2 (`store.ts`).

Two files: `chunk.ts` (pure fixed-line-window chunker) and
`indexer.ts` (walk → classify → hash → chunk/parse → upsert). This is
the module with the richest failure surface in the plan — one bad
spec directory must never abort the whole reindex.

**Behavior contract (load-bearing, matches the Testing Strategy in
000-overview.md exactly):**

- `.ai/specs/**` is always handled by the dedicated plan-directory
  path, never by the generic source-file chunker, even though the
  generic walk passes through it (`kind` is decided per file, not per
  directory).
- The mtime fast-path skips a file entirely (no read, no hash) when
  its stored `mtime_ms` matches the filesystem. A changed mtime with
  an unchanged content hash still refreshes the stored mtime but does
  **not** re-chunk.
- A plan directory is only re-derived (`loadPlanDir` + graph rewrite)
  when at least one of its member files was added, updated, or
  removed this run — an unrelated plan directory is untouched, so a
  second reindex with no filesystem changes touches zero rows
  anywhere, including the spec-derived graph.
- `reindex()` records a `last_indexed_at` timestamp (via `store.ts`'s
  `meta` table, task 2) on every run, including a no-op run — `status`
  (task 9) reads it to report when the index was last built.
- A directory basename in `exclude_dirs` is never descended into.
- A file over 1 MB or containing a NUL byte is skipped and reported,
  never chunked, never crashes the run.
- `loadPlanDir` failing for a dirty plan directory falls back to
  chunking each of its `.md` files as plain source — the reindex
  summary's `skipped` array names the directory and the reason, it is
  never silently dropped.
- **Known v1 limitation, intentional:** if an entire plan directory is
  deleted from disk, its `plan:`/`task:` graph entities are not
  automatically cleaned up (recovering the plan slug from a directory
  that no longer exists isn't reliable). This is reported in `skipped`
  so it's visible, not silently wrong.

**Interfaces (produced):**

```ts
// chunk.ts
export interface Chunk { startLine: number; endLine: number; text: string }
export function chunkText(text: string, chunkLines: number, chunkOverlap: number): Chunk[];

// indexer.ts
export interface ReindexSummary {
  scanned: number; added: number; updated: number; unchanged: number; removed: number;
  skipped: Array<{ path: string; reason: string }>;
}
export function reindex(
  store: import('./store.ts').Store,
  projectRoot: string,
  knowledge: import('./config.ts').KnowledgeConfig,
  onlyPaths?: string[],
): ReindexSummary;
```

- [ ] **Step 1: Write the failing chunk tests**

Create `plugins/newton/tests/chunk.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkText } from '../scripts/lib/chunk.ts';

test('empty text produces no chunks', () => {
  assert.deepEqual(chunkText('', 60, 10), []);
});

test('text shorter than chunkLines produces exactly one chunk covering it all', () => {
  const text = 'a\nb\nc';
  assert.deepEqual(chunkText(text, 60, 10), [{ startLine: 1, endLine: 3, text: 'a\nb\nc' }]);
});

test('text exactly one window produces one chunk with no trailing empty chunk', () => {
  const lines = Array.from({ length: 10 }, (_, i) => `L${i + 1}`);
  const chunks = chunkText(lines.join('\n'), 10, 2);
  assert.equal(chunks.length, 1);
  assert.deepEqual(chunks[0], { startLine: 1, endLine: 10, text: lines.join('\n') });
});

test('overlapping windows cover every line with the documented overlap', () => {
  const lines = Array.from({ length: 10 }, (_, i) => `L${i + 1}`);
  const chunks = chunkText(lines.join('\n'), 4, 1);
  assert.deepEqual(chunks.map((c) => [c.startLine, c.endLine]), [
    [1, 4], [4, 7], [7, 10],
  ]);
  assert.equal(chunks[0].text, 'L1\nL2\nL3\nL4');
  assert.equal(chunks[1].text, 'L4\nL5\nL6\nL7'); // line 4 appears in both — the overlap
});

test('a single line of text produces one chunk', () => {
  assert.deepEqual(chunkText('only line', 60, 10), [{ startLine: 1, endLine: 1, text: 'only line' }]);
});
```

- [ ] **Step 2: Run chunk tests to verify they fail, then implement**

Run: `node --test plugins/newton/tests/chunk.test.ts` → FAIL
(`ERR_MODULE_NOT_FOUND`).

Create `plugins/newton/scripts/lib/chunk.ts`:

```ts
export interface Chunk {
  startLine: number;
  endLine: number;
  text: string;
}

export function chunkText(text: string, chunkLines: number, chunkOverlap: number): Chunk[] {
  if (text.length === 0) return [];
  const lines = text.split('\n');
  const step = Math.max(1, chunkLines - chunkOverlap);
  const chunks: Chunk[] = [];
  for (let start = 0; start < lines.length; start += step) {
    const end = Math.min(start + chunkLines, lines.length);
    chunks.push({ startLine: start + 1, endLine: end, text: lines.slice(start, end).join('\n') });
    if (end >= lines.length) break;
  }
  return chunks;
}
```

Run again: PASS.

- [ ] **Step 3: Write the failing indexer tests**

Create `plugins/newton/tests/indexer.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, utimesSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultConfig } from '../scripts/lib/config.ts';
import { openStore, getEntity, getRelations, countEntities, countChunks, getMeta, planEntityId, taskEntityId, fileEntityId } from '../scripts/lib/store.ts';
import { reindex } from '../scripts/lib/indexer.ts';

function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'newton-index-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n'.repeat(5));
  mkdirSync(join(root, 'node_modules', 'dep'), { recursive: true });
  writeFileSync(join(root, 'node_modules', 'dep', 'index.js'), 'module.exports = 1;\n');
  writeFileSync(join(root, 'src', 'image.bin'), Buffer.from([0x00, 0x01, 0x02, 0x00]));
  writeFileSync(join(root, 'src', 'huge.txt'), 'x'.repeat(1_000_001));

  mkdirSync(join(root, '.ai', 'specs', '2026-01-01-demo'), { recursive: true });
  writeFileSync(
    join(root, '.ai', 'specs', '2026-01-01-demo', '000-overview.md'),
    '---\nplan: demo\ncreated: 2026-01-01\nstatus: approved\ntasks: 1\n---\n\n# Demo\n\nSome overview prose.\n',
  );
  writeFileSync(
    join(root, '.ai', 'specs', '2026-01-01-demo', '001-first.md'),
    '---\ntask: 1\nslug: first\nrequires: []\nstatus: pending\nfiles:\n  - src/a.ts\n---\n\n# One\n\nbody text\n',
  );

  mkdirSync(join(root, '.ai', 'specs', '2026-01-01-broken'), { recursive: true });
  writeFileSync(
    join(root, '.ai', 'specs', '2026-01-01-broken', '000-overview.md'),
    '---\nplan: broken\ncreated: 2026-01-01\nstatus: approved\ntasks: 1\n---\n\n# Broken\n',
  );
  writeFileSync(
    join(root, '.ai', 'specs', '2026-01-01-broken', '001-oops.md'),
    '---\ntask: 1\nslug: wrong-name\nrequires: []\nstatus: pending\nfiles:\n  - a.ts\n---\n\nfilename does not match slug\n',
  );

  return root;
}

test('reindex classifies, chunks, skips, and links a fixture tree', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'knowledge.db'));
  const summary = reindex(store, root, defaultConfig().knowledge);

  assert.equal(summary.skipped.some((s) => s.path === 'src/image.bin' && s.reason === 'binary file'), true);
  assert.equal(summary.skipped.some((s) => s.path === 'src/huge.txt' && /exceeds/.test(s.reason)), true);
  assert.equal(summary.skipped.some((s) => s.path.includes('2026-01-01-broken')), true);

  // node_modules was excluded entirely
  assert.equal(summary.scanned < 20, true);
  const counts = countEntities(store);
  assert.equal(counts.plan, 1); // only the valid plan dir produced structured entities
  assert.equal(counts.task, 1);
  assert.equal(counts.file >= 2, true); // src/a.ts, plus the broken dir's files as plain fallback

  assert.notEqual(getEntity(store, planEntityId('demo')), undefined);
  assert.notEqual(getEntity(store, taskEntityId('demo', 1)), undefined);
  assert.deepEqual(getRelations(store, planEntityId('demo'), 'has_task'), [
    { src: 'plan:demo', relation: 'has_task', dst: 'task:demo:1' },
  ]);
  assert.deepEqual(getRelations(store, taskEntityId('demo', 1), 'touches'), [
    { src: 'task:demo:1', relation: 'touches', dst: 'file:src/a.ts' },
  ]);
  assert.notEqual(getEntity(store, fileEntityId('src/a.ts')), undefined);
  assert.equal(countChunks(store) > 0, true);

  store.close();
});

test('a second reindex with no filesystem changes touches zero new/updated rows', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'knowledge.db'));
  reindex(store, root, defaultConfig().knowledge);
  const chunksAfterFirst = countChunks(store);

  const second = reindex(store, root, defaultConfig().knowledge);

  assert.equal(second.added, 0);
  assert.equal(second.updated, 0);
  assert.equal(second.removed, 0);
  assert.equal(countChunks(store), chunksAfterFirst); // spec-derived chunks untouched too
  store.close();
});

test('reindex records a last_indexed_at timestamp on every run, including no-op runs', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'knowledge.db'));
  reindex(store, root, defaultConfig().knowledge);
  const first = getMeta(store, 'last_indexed_at');
  assert.notEqual(first, undefined);
  assert.ok(!Number.isNaN(Date.parse(first as string)));

  reindex(store, root, defaultConfig().knowledge); // no filesystem changes
  const second = getMeta(store, 'last_indexed_at');
  assert.notEqual(second, undefined);
  store.close();
});

test('editing one file only re-chunks that file, not its untouched siblings', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'knowledge.db'));
  reindex(store, root, defaultConfig().knowledge);

  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 2; // changed\n'.repeat(5));
  const future = new Date(Date.now() + 5000);
  utimesSync(join(root, 'src', 'a.ts'), future, future);

  const summary = reindex(store, root, defaultConfig().knowledge);
  assert.equal(summary.updated, 1);
  assert.equal(summary.added, 0);
  store.close();
});

test('deleting a file removes its file row, chunks, and entity on the next full reindex', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'knowledge.db'));
  reindex(store, root, defaultConfig().knowledge);
  assert.notEqual(getEntity(store, fileEntityId('src/a.ts')), undefined);

  rmSync(join(root, 'src', 'a.ts'));
  const summary = reindex(store, root, defaultConfig().knowledge);

  assert.equal(summary.removed >= 1, true);
  assert.equal(getEntity(store, fileEntityId('src/a.ts')), undefined);
  store.close();
});

test('reindex with an explicit onlyPaths list does not sweep for deletions elsewhere', () => {
  const root = fixtureRoot();
  const store = openStore(join(root, '.newton', 'knowledge.db'));
  reindex(store, root, defaultConfig().knowledge);

  rmSync(join(root, 'src', 'image.bin'));
  const summary = reindex(store, root, defaultConfig().knowledge, ['src/a.ts']);

  assert.equal(summary.removed, 0); // targeted reindex never sweeps
  assert.equal(summary.scanned, 1);
  store.close();
});
```

- [ ] **Step 4: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/indexer.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 5: Implement `plugins/newton/scripts/lib/indexer.ts`**

```ts
import { readFileSync, statSync, readdirSync, existsSync } from 'node:fs';
import type { Dirent, Stats } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { KnowledgeConfig } from './config.ts';
import { extractFrontmatter } from './frontmatter.ts';
import { loadPlanDir, PlanValidationError } from './plan.ts';
import { chunkText } from './chunk.ts';
import {
  type Store, getFile, upsertFile, deleteFile, listFilePaths, replaceChunks,
  upsertEntity, deletePlanAndTasks, replaceRelationsFrom, setMeta,
  fileEntityId, planEntityId, taskEntityId,
} from './store.ts';

const MAX_FILE_BYTES = 1_000_000;
const SPECS_PREFIX = '.ai/specs/';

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

function walkFiles(root: string, excludeDirs: string[]): string[] {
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
        if (excludeDirs.includes(entry.name)) continue;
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

function candidatePaths(projectRoot: string, knowledge: KnowledgeConfig, onlyPaths: string[]): string[] {
  if (onlyPaths.length > 0) return Array.from(new Set(onlyPaths));
  const all: string[] = [];
  for (const root of knowledge.roots) {
    for (const full of walkFiles(join(projectRoot, root), knowledge.exclude_dirs)) {
      all.push(toPosixRelative(projectRoot, full));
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
  const absDir = join(projectRoot, '.ai', 'specs', dirName);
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

- [ ] **Step 6: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/chunk.test.ts plugins/newton/tests/indexer.test.ts`
Expected: PASS — all tests, 0 failures. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 7: Commit**

```bash
git add plugins/newton/scripts/lib/chunk.ts plugins/newton/scripts/lib/indexer.ts plugins/newton/tests/chunk.test.ts plugins/newton/tests/indexer.test.ts
git commit -m "$(cat <<'EOF'
feat: add fixed-window chunker and filesystem indexer

Fast-path staleness via mtime + sha256 fallback; a bad spec directory
degrades to plain-text indexing instead of aborting the run; only
dirty plan directories get re-derived per reindex.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
