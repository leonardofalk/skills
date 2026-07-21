import { type Store, type EntityRow, type RelationKind, getEntity, getRelations } from './store.ts';

export interface NeighborRef {
  id: string;
  relation: RelationKind;
  depth: number;
  found: boolean;
  entity?: EntityRow;
}

export interface TraverseResult {
  found: boolean;
  entity?: EntityRow;
  neighbors: NeighborRef[];
}

export function traverse(
  store: Store,
  entityId: string,
  relation: RelationKind | undefined,
  depth: number,
): TraverseResult {
  const entity = getEntity(store, entityId);
  if (entity === undefined) {
    return { found: false, neighbors: [] };
  }

  const neighbors: NeighborRef[] = [];
  const visited = new Set<string>([entityId]);
  let frontier = [entityId];

  for (let d = 1; d <= depth && frontier.length > 0; d++) {
    const next: string[] = [];
    for (const src of frontier) {
      for (const rel of getRelations(store, src, relation)) {
        if (visited.has(rel.dst)) continue;
        visited.add(rel.dst);
        const dstEntity = getEntity(store, rel.dst);
        neighbors.push({ id: rel.dst, relation: rel.relation, depth: d, found: dstEntity !== undefined, entity: dstEntity });
        next.push(rel.dst);
      }
    }
    frontier = next;
  }

  return { found: true, entity, neighbors };
}
