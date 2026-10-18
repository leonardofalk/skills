import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { parse } from 'yaml';

test('the same standalone skill is packaged for Claude, Codex and Hermes with resolvable references', () => {
  const root = resolve(import.meta.dirname, '..');
  const claude = JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'), 'utf8'));
  const codex = JSON.parse(readFileSync(join(root, '.codex-plugin/plugin.json'), 'utf8'));
  const hermes = parse(readFileSync(join(root, 'plugin.yaml'), 'utf8'));
  for (const manifest of [codex, hermes]) {
    assert.equal(manifest.name, claude.name); assert.equal(manifest.version, claude.version);
    assert.equal(manifest.description, claude.description);
  }
  const visited = new Set<string>();
  const visit = (file: string): void => {
    if (visited.has(file)) return; visited.add(file);
    assert.ok(existsSync(file), `Missing reference: ${file}`);
    const content = readFileSync(file, 'utf8');
    for (const link of content.matchAll(/\]\(([^)]+\.md)\)/g)) {
      if (/^https?:/.test(link[1]!)) continue;
      const target = resolve(dirname(file), link[1]!);
      assert.ok(!relative(root, target).startsWith('..'), 'References must ship in the plugin');
      visit(target);
    }
  };
  const skillPath = join(root, 'skills/run/SKILL.md'); visit(skillPath);
  const skill = readFileSync(skillPath, 'utf8');
  const metadata = parse(skill.split('---')[1]!);
  assert.equal(metadata.name, 'run');
  assert.equal(metadata.metadata.model, 'opus'); assert.equal(metadata.metadata.effort, 'high');
  assert.ok(metadata.metadata.author); assert.ok(metadata.metadata.created_at); assert.ok(metadata.metadata.updated_at);
  assert.equal(metadata.model, undefined, 'Model preference must not override the host model');
  assert.ok(visited.size >= 8);
  for (const path of hermes.skills) assert.ok(existsSync(join(root, path, 'SKILL.md')));
  assert.ok(existsSync(join(root, codex.skills, 'run/SKILL.md')));
});
