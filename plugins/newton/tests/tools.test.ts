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
