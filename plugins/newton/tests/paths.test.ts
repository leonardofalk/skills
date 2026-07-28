import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  specsDir,
  configFile,
  guardrailScriptsDir,
  knowledgeDbPath,
  gitignoreFile,
} from '../scripts/lib/paths.ts';

const ROOT = '/repo';

test('specsDir points at .newton/specs under the project root', () => {
  assert.equal(specsDir(ROOT), join(ROOT, '.newton', 'specs'));
});

test('configFile points at .newton/config.json under the project root', () => {
  assert.equal(configFile(ROOT), join(ROOT, '.newton', 'config.json'));
});

test('guardrailScriptsDir namespaces guard rails under the plan slug', () => {
  assert.equal(
    guardrailScriptsDir(ROOT, 'healthz-endpoint'),
    join(ROOT, '.newton', 'tmp', 'scripts', 'healthz-endpoint'),
  );
});

test('guardrailScriptsDir uses a different directory per plan slug', () => {
  assert.notEqual(guardrailScriptsDir(ROOT, 'plan-a'), guardrailScriptsDir(ROOT, 'plan-b'));
});

test('knowledgeDbPath points at .newton/db/knowledge.sqlite under the project root', () => {
  assert.equal(knowledgeDbPath(ROOT), join(ROOT, '.newton', 'db', 'knowledge.sqlite'));
});

test('gitignoreFile points at .gitignore directly under project root, not under .newton', () => {
  assert.equal(gitignoreFile(ROOT), join(ROOT, '.gitignore'));
});

test('every builder is rooted under a different projectRoot when given one', () => {
  assert.equal(specsDir('/a'), join('/a', '.newton', 'specs'));
  assert.equal(specsDir('/b'), join('/b', '.newton', 'specs'));
  assert.notEqual(specsDir('/a'), specsDir('/b'));
});
