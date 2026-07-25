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
      description: 'Hybrid full-text search (BM25) over indexed repo code, docs, and .newton/specs plans.',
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
