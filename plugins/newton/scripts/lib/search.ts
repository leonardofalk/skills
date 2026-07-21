import type { Store } from './store.ts';

export interface SearchHit {
  entityId: string;
  path: string;
  startLine: number;
  endLine: number;
  snippet: string;
  score: number;
}

export class SearchQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SearchQueryError';
  }
}

function toHit(row: Record<string, unknown>): SearchHit {
  return {
    entityId: row.entity_id as string,
    path: row.path as string,
    startLine: row.start_line as number,
    endLine: row.end_line as number,
    snippet: row.snip as string,
    score: row.score as number,
  };
}

export function searchChunks(
  store: Store,
  query: string,
  topK: number,
  kind?: 'file' | 'plan' | 'task',
): SearchHit[] {
  const columns = `entity_id, path, start_line, end_line,
    snippet(chunks, 4, '[', ']', '...', 12) AS snip,
    bm25(chunks) AS score`;
  try {
    const rows = kind === undefined
      ? store.db.prepare(`SELECT ${columns} FROM chunks WHERE chunks MATCH ? ORDER BY score ASC LIMIT ?`).all(query, topK)
      : store.db.prepare(`SELECT ${columns} FROM chunks WHERE chunks MATCH ? AND entity_id LIKE ? ORDER BY score ASC LIMIT ?`)
          .all(query, `${kind}:%`, topK);
    return (rows as Array<Record<string, unknown>>).map(toHit);
  } catch (e) {
    throw new SearchQueryError(`search query failed: ${(e as Error).message}`);
  }
}
