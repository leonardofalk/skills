import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parse } from 'yaml';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const PLUGIN = 'blender';
const SHARED = {
  name: PLUGIN,
  version: '0.1.0',
  description: 'Diagnose a configured Blender MCP bridge and capture read-only scene snapshots.',
  author: { name: 'Leonardo', email: 'leonardo.falk@hotmail.com' },
  license: 'UNLICENSED',
};
const INTERFACE = {
  displayName: 'Blender',
  shortDescription: 'Diagnose Blender MCP and capture read-only scene snapshots.',
  longDescription:
    'Provides deterministic setup and scene-inspection workflows for an existing Blender MCP bridge. It validates the bridge with a live scene read and captures compact, read-only scene metadata without changing Blender.',
  developerName: 'Leonardo',
  category: 'Productivity',
  capabilities: ['Interactive'],
  defaultPrompt: [
    'Diagnose my configured Blender MCP bridge.',
    'Capture a read-only snapshot of my current Blender scene.',
    'Check whether Blender MCP can read my current scene.',
  ],
};

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as Record<string, unknown>;
}

function entry(entries: unknown, name: string): Record<string, unknown> {
  assert.ok(Array.isArray(entries));
  const result = entries.find((candidate) => {
    return typeof candidate === 'object' && candidate !== null && candidate.name === name;
  });
  assert.ok(result, `missing ${name} marketplace entry`);
  return result as Record<string, unknown>;
}

test('publishes the Blender contract in every marketplace format', () => {
  for (const path of [
    '.claude-plugin/marketplace.json',
    '.agents/plugins/marketplace.json',
    'plugins/blender/.claude-plugin/plugin.json',
    'plugins/blender/.codex-plugin/plugin.json',
    'plugins/blender/plugin.yaml',
  ]) {
    assert.ok(existsSync(join(ROOT, path)), `missing ${path}`);
  }

  const claudeMarketplace = readJson('.claude-plugin/marketplace.json');
  const codexMarketplace = readJson('.agents/plugins/marketplace.json');
  const claudeManifest = readJson('plugins/blender/.claude-plugin/plugin.json');
  const codexManifest = readJson('plugins/blender/.codex-plugin/plugin.json');
  const hermesManifest = parse(readFileSync(join(ROOT, 'plugins/blender/plugin.yaml'), 'utf8'));

  assert.deepEqual(claudeManifest, SHARED);
  assert.deepEqual(codexManifest, { ...SHARED, interface: INTERFACE, skills: './skills/' });
  assert.deepEqual(entry(claudeMarketplace.plugins, PLUGIN), {
    ...SHARED,
    category: 'productivity',
    source: './plugins/blender',
  });
  assert.deepEqual(entry(codexMarketplace.plugins, PLUGIN), {
    ...SHARED,
    source: { source: 'local', path: './plugins/blender' },
    policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
    category: INTERFACE.category,
  });
  assert.deepEqual(hermesManifest, {
    ...SHARED,
    manifest_version: 1,
    kind: 'standalone',
    skills: ['./skills/setup', './skills/scene'],
  });
  const output = execFileSync(process.execPath, ['scripts/validate-marketplaces.ts'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.match(output, /All manifests valid\./);
});
