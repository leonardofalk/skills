import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findMissingGuardrails, cleanupGuardrailScripts, GuardrailError } from '../scripts/lib/guardrails.ts';
import { guardrailScriptsDir } from '../scripts/lib/paths.ts';
import type { HookEntry } from '../scripts/lib/types.ts';

function freshProject(): string {
  return mkdtempSync(join(tmpdir(), 'newton-guardrails-'));
}

function hook(uses: string, check?: string): HookEntry {
  return check === undefined
    ? { uses, continue_on_error: false }
    : { uses, continue_on_error: false, check };
}

test('findMissingGuardrails ignores skill: hook entries', () => {
  const root = freshProject();
  assert.deepEqual(findMissingGuardrails(root, 'demo', [hook('skill:newton:plan')]), []);
});

test('findMissingGuardrails ignores script: entries outside the guard-rail dir', () => {
  const root = freshProject();
  const found = findMissingGuardrails(root, 'demo', [hook('script:scripts/other.ts', 'checks other things')]);
  assert.deepEqual(found, []);
});

test('findMissingGuardrails skips a guard-rail script that already exists on disk', () => {
  const root = freshProject();
  const dir = guardrailScriptsDir(root, 'demo');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'check-migrations.ts'), '// present\n');
  const found = findMissingGuardrails(root, 'demo', [
    hook('script:.newton/tmp/scripts/demo/check-migrations.ts', 'migrations table has no pending rows'),
  ]);
  assert.deepEqual(found, []);
});

test('findMissingGuardrails reports a missing in-dir script with its check sentence', () => {
  const root = freshProject();
  const found = findMissingGuardrails(root, 'demo', [
    hook('script:.newton/tmp/scripts/demo/check-migrations.ts', 'migrations table has no pending rows'),
  ]);
  assert.equal(found.length, 1);
  assert.equal(found[0].uses, 'script:.newton/tmp/scripts/demo/check-migrations.ts');
  assert.equal(found[0].scriptPath, join(guardrailScriptsDir(root, 'demo'), 'check-migrations.ts'));
  assert.equal(found[0].check, 'migrations table has no pending rows');
});

test('findMissingGuardrails throws GuardrailError when a missing in-dir script has no check line', () => {
  const root = freshProject();
  assert.throws(
    () => findMissingGuardrails(root, 'demo', [hook('script:.newton/tmp/scripts/demo/check-migrations.ts')]),
    GuardrailError,
  );
});

test('cleanupGuardrailScripts removes the whole per-plan guard-rail directory', () => {
  const root = freshProject();
  const dir = guardrailScriptsDir(root, 'demo');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'check-migrations.ts'), '// present\n');
  cleanupGuardrailScripts(root, 'demo');
  assert.equal(existsSync(dir), false);
});

test('cleanupGuardrailScripts does not throw when the directory never existed', () => {
  const root = freshProject();
  assert.doesNotThrow(() => cleanupGuardrailScripts(root, 'never-generated'));
});
