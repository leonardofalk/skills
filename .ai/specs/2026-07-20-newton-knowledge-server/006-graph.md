---
task: 6
slug: graph
requires: [2]
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/lib/graph.ts
  - plugins/newton/tests/graph.test.ts
---

# Task Six — graph traversal

Read `000-overview.md` first (tool surface, entity/relation kinds,
"unresolved touches ref" behavior). Requires Task 2 (`store.ts`).
Breadth-first traversal from one entity, filtered to at most one
relation kind per call (matching the `traverse` tool's flat
interface), bounded by depth, with cycle protection via a visited set
— the graph is expected to be a DAG but a bad hand-edited plan file
could introduce a cycle, and traversal must still terminate.

**Interfaces (produced):**

```ts
export interface NeighborRef {
  id: string;
  relation: import('./store.ts').RelationKind;
  depth: number;
  found: boolean;
  entity?: import('./store.ts').EntityRow;
}
export interface TraverseResult {
  found: boolean;
  entity?: import('./store.ts').EntityRow;
  neighbors: NeighborRef[];
}
export function traverse(
  store: import('./store.ts').Store,
  entityId: string,
  relation: import('./store.ts').RelationKind | undefined,
  depth: number,
): TraverseResult;
```

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/graph.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openStore, upsertEntity, replaceRelationsFrom,
  planEntityId, taskEntityId, fileEntityId,
} from '../scripts/lib/store.ts';
import { traverse } from '../scripts/lib/graph.ts';

function seededStore() {
  const dir = mkdtempSync(join(tmpdir(), 'newton-graph-'));
  const store = openStore(join(dir, 'knowledge.db'));
  upsertEntity(store, { id: planEntityId('p'), kind: 'plan', label: 'p', path: null });
  upsertEntity(store, { id: taskEntityId('p', 1), kind: 'task', label: 'p:1', path: null });
  upsertEntity(store, { id: taskEntityId('p', 2), kind: 'task', label: 'p:2', path: null });
  replaceRelationsFrom(store, planEntityId('p'), 'has_task', [taskEntityId('p', 1), taskEntityId('p', 2)]);
  replaceRelationsFrom(store, taskEntityId('p', 2), 'requires', [taskEntityId('p', 1)]);
  replaceRelationsFrom(store, taskEntityId('p', 1), 'touches', [fileEntityId('a.ts')]); // a.ts is never indexed as a file entity
  return store;
}

test('traverse on an unknown entity id reports found: false with no neighbors', () => {
  const store = seededStore();
  assert.deepEqual(traverse(store, 'plan:nope', undefined, 1), { found: false, neighbors: [] });
  store.close();
});

test('depth 1 with no relation filter returns every direct neighbor', () => {
  const store = seededStore();
  const result = traverse(store, planEntityId('p'), undefined, 1);
  assert.equal(result.found, true);
  assert.equal(result.entity?.id, 'plan:p');
  assert.deepEqual(
    result.neighbors.map((n) => [n.id, n.relation, n.depth, n.found]).sort(),
    [['task:p:1', 'has_task', 1, true], ['task:p:2', 'has_task', 1, true]].sort(),
  );
  store.close();
});

test('a relation filter restricts which edges are followed', () => {
  const store = seededStore();
  const result = traverse(store, taskEntityId('p', 1), 'touches', 1);
  assert.equal(result.neighbors.length, 1);
  assert.equal(result.neighbors[0].id, 'file:a.ts');
  store.close();
});

test('an edge to an entity that was never indexed reports found: false, not a crash', () => {
  const store = seededStore();
  const result = traverse(store, taskEntityId('p', 1), 'touches', 1);
  assert.equal(result.neighbors[0].found, false);
  assert.equal(result.neighbors[0].entity, undefined);
  store.close();
});

test('depth 2 follows a second hop and tags each neighbor with its actual depth', () => {
  const store = seededStore();
  const result = traverse(store, planEntityId('p'), undefined, 2);
  const byId = new Map(result.neighbors.map((n) => [n.id, n]));
  assert.equal(byId.get('task:p:1')?.depth, 1);
  assert.equal(byId.get('task:p:2')?.depth, 1);
  // task:p:2 --requires--> task:p:1 is reachable at depth 2 too, but task:p:1
  // was already visited at depth 1 and must not be listed twice
  assert.equal(result.neighbors.filter((n) => n.id === 'task:p:1').length, 1);
  store.close();
});

test('a cycle terminates traversal instead of looping forever', () => {
  const store = seededStore();
  replaceRelationsFrom(store, taskEntityId('p', 1), 'requires', [taskEntityId('p', 2)]); // p:1 <-> p:2 cycle
  const result = traverse(store, taskEntityId('p', 1), 'requires', 5);
  assert.equal(result.neighbors.filter((n) => n.id === taskEntityId('p', 2)).length, 1);
  store.close();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/graph.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/graph.ts`**

```ts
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/graph.test.ts`
Expected: PASS — all tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add plugins/newton/scripts/lib/graph.ts plugins/newton/tests/graph.test.ts
git commit -m "$(cat <<'EOF'
feat: add breadth-first knowledge-graph traversal

Depth-bounded, single-relation-filtered, cycle-safe; edges to
never-indexed entities report found: false instead of crashing.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
