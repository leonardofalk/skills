---
task: 9
slug: tools
requires: [4, 5, 6, 7]
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/scripts/lib/tools.ts
  - plugins/newton/tests/tools.test.ts
---

# Task Nine — the 5 MCP tool definitions

Read `000-overview.md` first (tool table, JSON schemas). Requires Task
4 (`validators.ts`), Task 5 (`indexer.ts`), Task 6 (`graph.ts`), Task 7
(`search.ts`) — and Task 2's `getMeta`/`setMeta` for the `status` tool
(this plan's task 2/5 already carry that addition). This is the
adapter layer: it turns `store.ts` + `indexer.ts` + `graph.ts` +
`search.ts` + `validators.ts` into `ToolDef[]` (task 3's shape), ready
to hand to `createDispatcher`.

`status`'s staleness check compares every tracked file's stored
`mtime_ms` against its live filesystem mtime (a cheap `stat()` sweep,
no reads, no hashing) — a mismatch, or a file that has vanished since
the last reindex, both count as stale.

**Interfaces (produced):**

```ts
export interface ToolsContext {
  store: import('./store.ts').Store;
  projectRoot: string;
  knowledge: import('./config.ts').KnowledgeConfig;
}
export function createTools(ctx: ToolsContext): import('./mcp-protocol.ts').ToolDef[];
```

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/tools.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultConfig } from '../scripts/lib/config.ts';
import { openStore, fileEntityId } from '../scripts/lib/store.ts';
import { reindex } from '../scripts/lib/indexer.ts';
import { createDispatcher, type JsonRpcRequest } from '../scripts/lib/mcp-protocol.ts';
import { createTools } from '../scripts/lib/tools.ts';

function seededContext() {
  const root = mkdtempSync(join(tmpdir(), 'newton-tools-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export function hybridRetrieval() { return 1; }\n');
  const store = openStore(join(root, '.newton', 'knowledge.db'));
  const knowledge = defaultConfig().knowledge;
  reindex(store, root, knowledge);
  return { store, projectRoot: root, knowledge };
}

test('createTools returns exactly the 5 documented tools with matching schemas', () => {
  const ctx = seededContext();
  const tools = createTools(ctx);
  assert.deepEqual(tools.map((t) => t.name).sort(), ['get_entity', 'reindex', 'search', 'status', 'traverse']);
  const search = tools.find((t) => t.name === 'search')!;
  assert.deepEqual(search.inputSchema, {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 1 },
      top_k: { type: 'integer', minimum: 1, maximum: 50 },
      kind: { type: 'string', enum: ['file', 'plan', 'task'] },
    },
    required: ['query'],
  });
  ctx.store.close();
});

test('search tool finds the indexed file and applies the configured default top_k', () => {
  const ctx = seededContext();
  const tools = createTools(ctx);
  const search = tools.find((t) => t.name === 'search')!;
  const result = search.handler({ query: 'hybridRetrieval' }) as { hits: Array<{ path: string }> };
  assert.equal(result.hits.length, 1);
  assert.equal(result.hits[0].path, 'src/a.ts');
  ctx.store.close();
});

test('get_entity tool returns found: true for an indexed file, false for an unknown id', () => {
  const ctx = seededContext();
  const tools = createTools(ctx);
  const getEntityTool = tools.find((t) => t.name === 'get_entity')!;
  const found = getEntityTool.handler({ id: fileEntityId('src/a.ts') }) as { found: boolean };
  assert.equal(found.found, true);
  const missing = getEntityTool.handler({ id: 'file:nope.ts' }) as { found: boolean };
  assert.equal(missing.found, false);
  ctx.store.close();
});

test('traverse tool walks from the indexed file entity (no neighbors expected here)', () => {
  const ctx = seededContext();
  const tools = createTools(ctx);
  const traverseTool = tools.find((t) => t.name === 'traverse')!;
  const result = traverseTool.handler({ entity_id: fileEntityId('src/a.ts') }) as { found: boolean; neighbors: unknown[] };
  assert.equal(result.found, true);
  assert.deepEqual(result.neighbors, []);
  ctx.store.close();
});

test('reindex tool picks up a newly added file', () => {
  const ctx = seededContext();
  const tools = createTools(ctx);
  writeFileSync(join(ctx.projectRoot, 'src', 'b.ts'), 'export const b = 2;\n');
  const reindexTool = tools.find((t) => t.name === 'reindex')!;
  const summary = reindexTool.handler({}) as { added: number };
  assert.equal(summary.added, 1);
  ctx.store.close();
});

test('status tool reports counts, a parseable last_indexed_at, and stale: false right after reindexing', () => {
  const ctx = seededContext();
  const tools = createTools(ctx);
  const statusTool = tools.find((t) => t.name === 'status')!;
  const status = statusTool.handler(undefined) as {
    lastIndexedAt: string | null; entities: Record<string, number>; chunks: number; stale: boolean;
  };
  assert.notEqual(status.lastIndexedAt, null);
  assert.ok(!Number.isNaN(Date.parse(status.lastIndexedAt as string)));
  assert.equal(status.entities.file, 1);
  assert.ok(status.chunks > 0);
  assert.equal(status.stale, false);
  ctx.store.close();
});

test('status tool reports stale: true after a tracked file changes on disk without a reindex', () => {
  const ctx = seededContext();
  const tools = createTools(ctx);
  writeFileSync(join(ctx.projectRoot, 'src', 'a.ts'), 'export function changed() {}\n');
  const status = tools.find((t) => t.name === 'status')!.handler(undefined) as { stale: boolean };
  assert.equal(status.stale, true);
  ctx.store.close();
});

test('wired into the real dispatcher, an invalid search call is a protocol INVALID_PARAMS error', async () => {
  const ctx = seededContext();
  const dispatch = createDispatcher(createTools(ctx), { name: 'newton-knowledge', version: '0.1.0' });
  const req: JsonRpcRequest = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search', arguments: {} } };
  const res = await dispatch(req);
  assert.equal((res as { error: { code: number } }).error.code, -32602);
  ctx.store.close();
});

test('wired into the real dispatcher, a valid search call round-trips through tools/call', async () => {
  const ctx = seededContext();
  const dispatch = createDispatcher(createTools(ctx), { name: 'newton-knowledge', version: '0.1.0' });
  const req: JsonRpcRequest = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search', arguments: { query: 'hybridRetrieval' } } };
  const res = await dispatch(req) as { result: { content: Array<{ text: string }>; isError: boolean } };
  assert.equal(res.result.isError, false);
  const payload = JSON.parse(res.result.content[0].text) as { hits: Array<{ path: string }> };
  assert.equal(payload.hits[0].path, 'src/a.ts');
  ctx.store.close();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/tools.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/tools.ts`**

```ts
import { statSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolDef } from './mcp-protocol.ts';
import type { KnowledgeConfig } from './config.ts';
import {
  type Store, getEntity, listFilePaths, getFile, countEntities, countChunks, getMeta,
} from './store.ts';
import { traverse } from './graph.ts';
import { searchChunks } from './search.ts';
import { reindex } from './indexer.ts';
import {
  validateSearchArgs, validateGetEntityArgs, validateTraverseArgs,
  validateReindexArgs, validateStatusArgs,
} from './validators.ts';

export interface ToolsContext {
  store: Store;
  projectRoot: string;
  knowledge: KnowledgeConfig;
}

function computeStale(store: Store, projectRoot: string): boolean {
  for (const path of listFilePaths(store)) {
    const row = getFile(store, path);
    if (row === undefined) continue;
    try {
      const stat = statSync(join(projectRoot, path));
      if (stat.mtimeMs !== row.mtimeMs) return true;
    } catch {
      return true;
    }
  }
  return false;
}

export function createTools(ctx: ToolsContext): ToolDef[] {
  return [
    {
      name: 'search',
      description: 'Hybrid full-text search (BM25) over indexed repo code, docs, and .ai/specs plans.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', minLength: 1 },
          top_k: { type: 'integer', minimum: 1, maximum: 50 },
          kind: { type: 'string', enum: ['file', 'plan', 'task'] },
        },
        required: ['query'],
      },
      validate: (args) => {
        validateSearchArgs(args, ctx.knowledge.default_top_k);
      },
      handler: (args) => {
        const { query, topK, kind } = validateSearchArgs(args, ctx.knowledge.default_top_k);
        return { hits: searchChunks(ctx.store, query, topK, kind) };
      },
    },
    {
      name: 'get_entity',
      description: 'Fetch a single indexed entity (file, plan, or task) by id.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string', minLength: 1 } },
        required: ['id'],
      },
      validate: (args) => {
        validateGetEntityArgs(args);
      },
      handler: (args) => {
        const { id } = validateGetEntityArgs(args);
        const entity = getEntity(ctx.store, id);
        return entity === undefined ? { found: false } : { found: true, entity };
      },
    },
    {
      name: 'traverse',
      description: 'Walk the knowledge graph from an entity via its relations.',
      inputSchema: {
        type: 'object',
        properties: {
          entity_id: { type: 'string', minLength: 1 },
          relation: { type: 'string', enum: ['has_task', 'requires', 'touches'] },
          depth: { type: 'integer', minimum: 1, maximum: 5 },
        },
        required: ['entity_id'],
      },
      validate: (args) => {
        validateTraverseArgs(args);
      },
      handler: (args) => {
        const { entityId, relation, depth } = validateTraverseArgs(args);
        return traverse(ctx.store, entityId, relation, depth);
      },
    },
    {
      name: 'reindex',
      description: 'Incrementally rebuild the knowledge index from the filesystem.',
      inputSchema: {
        type: 'object',
        properties: { paths: { type: 'array', items: { type: 'string' } } },
        required: [],
      },
      validate: (args) => {
        validateReindexArgs(args);
      },
      handler: (args) => {
        const { paths } = validateReindexArgs(args);
        return reindex(ctx.store, ctx.projectRoot, ctx.knowledge, paths);
      },
    },
    {
      name: 'status',
      description: 'Report index health: last reindex time, entity/chunk counts, staleness.',
      inputSchema: { type: 'object', properties: {}, required: [] },
      validate: (args) => {
        validateStatusArgs(args);
      },
      handler: () => ({
        lastIndexedAt: getMeta(ctx.store, 'last_indexed_at') ?? null,
        entities: countEntities(ctx.store),
        chunks: countChunks(ctx.store),
        stale: computeStale(ctx.store, ctx.projectRoot),
      }),
    },
  ];
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/tools.test.ts`
Expected: PASS — all tests, 0 failures. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/tools.ts plugins/newton/tests/tools.test.ts
git commit -m "$(cat <<'EOF'
feat: wire the 5 MCP tool definitions for the knowledge server

search/get_entity/traverse/reindex/status adapters over store/graph/
search/indexer, validated end to end through the real JSON-RPC
dispatcher.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
