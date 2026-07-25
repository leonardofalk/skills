import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../scripts/mcp-server.ts';

function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'newton-server-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export function hybridRetrieval() { return 1; }\n');
  return root;
}

test('handleLine responds to initialize with the documented shape', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}');
  const parsed = JSON.parse(out as string);
  assert.equal(parsed.result.serverInfo.name, 'newton-knowledge');
  assert.deepEqual(parsed.result.capabilities, { tools: {} });
  server.close();
});

test('handleLine returns null for a notification', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('{"jsonrpc":"2.0","method":"notifications/initialized"}');
  assert.equal(out, null);
  server.close();
});

test('handleLine returns null for a blank line without throwing', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('   ');
  assert.equal(out, null);
  server.close();
});

test('handleLine returns a PARSE_ERROR response for invalid JSON, prefixed with an id of null', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('not json at all');
  const parsed = JSON.parse(out as string);
  assert.equal(parsed.id, null);
  assert.equal(parsed.error.code, -32700);
  server.close();
});

test('handleLine lists all 5 tools via tools/list', async () => {
  const server = createServer(fixtureRoot());
  const out = await server.handleLine('{"jsonrpc":"2.0","id":2,"method":"tools/list"}');
  const parsed = JSON.parse(out as string);
  assert.deepEqual(parsed.result.tools.map((t: { name: string }) => t.name).sort(), [
    'get_entity', 'reindex', 'search', 'status', 'traverse',
  ]);
  server.close();
});

test('handleLine runs a real search tool call end to end against the fixture project', async () => {
  const root = fixtureRoot();
  const server = createServer(root);
  await server.handleLine('{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"reindex","arguments":{}}}');
  const out = await server.handleLine(
    '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"search","arguments":{"query":"hybridRetrieval"}}}',
  );
  const parsed = JSON.parse(out as string);
  assert.equal(parsed.result.isError, false);
  const payload = JSON.parse(parsed.result.content[0].text);
  assert.equal(payload.hits[0].path, 'src/a.ts');
  server.close();
});

test('close() actually closes the underlying SQLite handle', async () => {
  const server = createServer(fixtureRoot());
  assert.equal(server.store.db.isOpen, true);
  server.close();
  assert.equal(server.store.db.isOpen, false);
});

test('createServer opens the SQLite database at .newton/db/knowledge.sqlite (decision 12)', () => {
  const root = fixtureRoot();
  const server = createServer(root);
  assert.equal(existsSync(join(root, '.newton', 'db', 'knowledge.sqlite')), true);
  server.close();
});
