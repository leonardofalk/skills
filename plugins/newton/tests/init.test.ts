import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInit } from '../scripts/init.ts';
import { defaultConfig } from '../scripts/lib/config.ts';
import { configFile, gitignoreFile } from '../scripts/lib/paths.ts';

function freshProject(): string {
  return mkdtempSync(join(tmpdir(), 'newton-init-'));
}

test('runInit on a fresh project writes defaultConfig() verbatim and creates .gitignore with both lines', () => {
  const root = freshProject();
  const outcome = runInit(root);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.message, 'newton: wrote .newton/config.json; added 2 gitignore line(s).');
  assert.equal(
    readFileSync(configFile(root), 'utf8'),
    `${JSON.stringify(defaultConfig(), null, 2)}\n`,
  );
  assert.equal(readFileSync(gitignoreFile(root), 'utf8'), '.newton/**\n!.newton/config.json\n');
});

test('runInit refuses when .newton/config.json already exists, and touches nothing', () => {
  const root = freshProject();
  mkdirSync(join(root, '.newton'), { recursive: true });
  writeFileSync(configFile(root), '{"custom":true}');
  writeFileSync(gitignoreFile(root), 'node_modules\n');
  const before = readFileSync(gitignoreFile(root), 'utf8');

  const outcome = runInit(root);

  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /already exists/);
  assert.equal(readFileSync(configFile(root), 'utf8'), '{"custom":true}');
  assert.equal(readFileSync(gitignoreFile(root), 'utf8'), before);
});

test('runInit does not duplicate gitignore lines already present, and reports .gitignore as untouched', () => {
  const root = freshProject();
  writeFileSync(gitignoreFile(root), 'dist/\n.newton/**\n!.newton/config.json\n');

  const outcome = runInit(root);

  assert.equal(
    outcome.message,
    'newton: wrote .newton/config.json; .gitignore already had required lines.',
  );
  const lines = readFileSync(gitignoreFile(root), 'utf8').split('\n');
  assert.equal(lines.filter((l) => l === '.newton/**').length, 1);
  assert.equal(lines.filter((l) => l === '!.newton/config.json').length, 1);
});

test('runInit creates .gitignore from scratch when it is absent', () => {
  const root = freshProject();
  assert.equal(existsSync(gitignoreFile(root)), false);

  runInit(root);

  assert.equal(readFileSync(gitignoreFile(root), 'utf8'), '.newton/**\n!.newton/config.json\n');
});

const CLI = new URL('../scripts/init.ts', import.meta.url).pathname;

test('CLI exits 0, prints a newton: message, and reads cwd from stdin JSON', () => {
  const root = freshProject();
  const stdout = execFileSync(process.execPath, [CLI], {
    encoding: 'utf8',
    input: JSON.stringify({ cwd: root }),
  });
  assert.match(stdout, /^newton: wrote/);
  assert.equal(existsSync(configFile(root)), true);
});

test('CLI exits nonzero and writes the refusal reason to stderr when already initialized', () => {
  const root = freshProject();
  mkdirSync(join(root, '.newton'), { recursive: true });
  writeFileSync(configFile(root), '{}');
  assert.throws(() =>
    execFileSync(process.execPath, [CLI], { encoding: 'utf8', input: JSON.stringify({ cwd: root }) }),
  );
});
