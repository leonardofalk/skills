export class ToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolInputError';
  }
}

export interface SearchArgs { query: string; topK: number; kind?: 'file' | 'plan' | 'task' }
export interface GetEntityArgs { id: string }
export interface TraverseArgs { entityId: string; relation?: 'has_task' | 'requires' | 'touches'; depth: number }
export interface ReindexArgs { paths: string[] }

const ENTITY_KINDS = ['file', 'plan', 'task'] as const;
const RELATION_KINDS = ['has_task', 'requires', 'touches'] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateSearchArgs(args: unknown, defaultTopK = 8): SearchArgs {
  if (!isRecord(args)) throw new ToolInputError('arguments must be an object');
  if (typeof args.query !== 'string' || args.query.length === 0) {
    throw new ToolInputError('"query" must be a non-empty string');
  }
  let topK = defaultTopK;
  if (args.top_k !== undefined) {
    if (typeof args.top_k !== 'number' || !Number.isInteger(args.top_k) || args.top_k < 1 || args.top_k > 50) {
      throw new ToolInputError('"top_k" must be an integer between 1 and 50');
    }
    topK = args.top_k;
  }
  let kind: SearchArgs['kind'];
  if (args.kind !== undefined) {
    if (typeof args.kind !== 'string' || !(ENTITY_KINDS as readonly string[]).includes(args.kind)) {
      throw new ToolInputError(`"kind" must be one of: ${ENTITY_KINDS.join(', ')}`);
    }
    kind = args.kind as SearchArgs['kind'];
  }
  return { query: args.query, topK, kind };
}

export function validateGetEntityArgs(args: unknown): GetEntityArgs {
  if (!isRecord(args)) throw new ToolInputError('arguments must be an object');
  if (typeof args.id !== 'string' || args.id.length === 0) {
    throw new ToolInputError('"id" must be a non-empty string');
  }
  return { id: args.id };
}

export function validateTraverseArgs(args: unknown): TraverseArgs {
  if (!isRecord(args)) throw new ToolInputError('arguments must be an object');
  if (typeof args.entity_id !== 'string' || args.entity_id.length === 0) {
    throw new ToolInputError('"entity_id" must be a non-empty string');
  }
  let relation: TraverseArgs['relation'];
  if (args.relation !== undefined) {
    if (typeof args.relation !== 'string' || !(RELATION_KINDS as readonly string[]).includes(args.relation)) {
      throw new ToolInputError(`"relation" must be one of: ${RELATION_KINDS.join(', ')}`);
    }
    relation = args.relation as TraverseArgs['relation'];
  }
  let depth = 1;
  if (args.depth !== undefined) {
    if (typeof args.depth !== 'number' || !Number.isInteger(args.depth) || args.depth < 1 || args.depth > 5) {
      throw new ToolInputError('"depth" must be an integer between 1 and 5');
    }
    depth = args.depth;
  }
  return { entityId: args.entity_id, relation, depth };
}

export function validateReindexArgs(args: unknown): ReindexArgs {
  if (args === undefined) return { paths: [] };
  if (!isRecord(args)) throw new ToolInputError('arguments must be an object');
  if (args.paths === undefined) return { paths: [] };
  if (!Array.isArray(args.paths)) throw new ToolInputError('"paths" must be an array of strings');
  const paths: string[] = [];
  for (const p of args.paths) {
    if (typeof p !== 'string') throw new ToolInputError('"paths" entries must be strings');
    paths.push(p);
  }
  return { paths };
}

export function validateStatusArgs(args: unknown): void {
  if (args !== undefined && !isRecord(args)) {
    throw new ToolInputError('arguments must be an object or omitted');
  }
}
