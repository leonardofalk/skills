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
