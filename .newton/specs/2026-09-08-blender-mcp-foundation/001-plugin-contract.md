---
task: 1
slug: plugin-contract
requires: []
status: pending
files:
  - .claude-plugin/marketplace.json
  - .agents/plugins/marketplace.json
  - plugins/blender/.claude-plugin/plugin.json
  - plugins/blender/.codex-plugin/plugin.json
  - plugins/blender/plugin.yaml
  - plugins/blender/tests/plugin-contract.test.ts
---

# Task One — Blender Plugin Contract

Read `000-overview.md` first.

## Interfaces

This task has no upstream dependency. It establishes the plugin identity that
tasks 002–006 must preserve:

- `plugins/blender/.claude-plugin/plugin.json` is the Claude manifest with
  `name: "blender"`, version `0.1.0`, the shared description, author, and
  license.
- `plugins/blender/.codex-plugin/plugin.json` has those byte-equivalent shared
  fields plus the exact `interface` object below. It intentionally has no
  `skills` field: `plugins/blender/skills/` does not exist until task 006, and
  the repository validator rejects a declared path that does not exist. Claude
  discovers skills by convention when task 006 creates them.
- `.claude-plugin/marketplace.json` registers `blender` with source
  `./plugins/blender` and lowercase category `productivity`.
- `.agents/plugins/marketplace.json` registers `blender` with local source
  `./plugins/blender`, the standard available/on-install policy, and category
  `Productivity`, matching the Codex interface category.
- `plugins/blender/plugin.yaml` is the Hermes standalone manifest and uses the
  same identity metadata.
- `plugins/blender/tests/plugin-contract.test.ts` proves the five manifests
  agree and that the repository's deterministic marketplace validator accepts
  them. Downstream tasks may rely on these paths and values without duplicating
  manifest validation.

The shared metadata is:

```ts
const SHARED = {
  name: 'blender',
  version: '0.1.0',
  description: 'Diagnose a configured Blender MCP bridge and capture read-only scene snapshots.',
  author: { name: 'Leonardo', email: 'leonardo.falk@hotmail.com' },
  license: 'UNLICENSED',
};
```

## Steps

- [ ] **Step 1: Write the failing plugin-contract test**

  Create `plugins/blender/tests/plugin-contract.test.ts` with this exact
  content. It names every artifact this task owns and runs the same deterministic
  validator used by `npm run validate`.

  ```ts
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
    assert.deepEqual(codexManifest, { ...SHARED, interface: INTERFACE });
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
    assert.deepEqual(hermesManifest, { ...SHARED, manifest_version: 1, kind: 'standalone' });
    const output = execFileSync(process.execPath, ['scripts/validate-marketplaces.ts'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.match(output, /All manifests valid\./);
  });
  ```

- [ ] **Step 2: Run the contract test and confirm the expected failure**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/plugin-contract.test.ts
  ```

  Expected output: exit code `1`, with a failed subtest named
  `publishes the Blender contract in every marketplace format` and the message
  `missing plugins/blender/.claude-plugin/plugin.json`. Do not weaken the test
  to make this initial state pass.

- [ ] **Step 3: Create the Claude plugin manifest**

  Create `plugins/blender/.claude-plugin/plugin.json` with this exact content:

  ```json
  {
    "name": "blender",
    "version": "0.1.0",
    "description": "Diagnose a configured Blender MCP bridge and capture read-only scene snapshots.",
    "author": {
      "name": "Leonardo",
      "email": "leonardo.falk@hotmail.com"
    },
    "license": "UNLICENSED"
  }
  ```

- [ ] **Step 4: Create the Codex plugin manifest**

  Create `plugins/blender/.codex-plugin/plugin.json` with this exact content:

  ```json
  {
    "name": "blender",
    "version": "0.1.0",
    "description": "Diagnose a configured Blender MCP bridge and capture read-only scene snapshots.",
    "author": {
      "name": "Leonardo",
      "email": "leonardo.falk@hotmail.com"
    },
    "license": "UNLICENSED",
    "interface": {
      "displayName": "Blender",
      "shortDescription": "Diagnose Blender MCP and capture read-only scene snapshots.",
      "longDescription": "Provides deterministic setup and scene-inspection workflows for an existing Blender MCP bridge. It validates the bridge with a live scene read and captures compact, read-only scene metadata without changing Blender.",
      "developerName": "Leonardo",
      "category": "Productivity",
      "capabilities": ["Interactive"],
      "defaultPrompt": [
        "Diagnose my configured Blender MCP bridge.",
        "Capture a read-only snapshot of my current Blender scene.",
        "Check whether Blender MCP can read my current scene."
      ]
    }
  }
  ```

- [ ] **Step 5: Create the Hermes plugin manifest**

  Create `plugins/blender/plugin.yaml` with this exact content:

  ```yaml
  name: blender
  version: 0.1.0
  description: "Diagnose a configured Blender MCP bridge and capture read-only scene snapshots."
  author:
    name: Leonardo
    email: leonardo.falk@hotmail.com
  license: UNLICENSED
  manifest_version: 1
  kind: standalone
  ```

- [ ] **Step 6: Register Blender in the Claude marketplace**

  Add this complete object as the final element of the existing `plugins` array
  in `.claude-plugin/marketplace.json`; preserve the existing marketplace
  object and the `newton`, `lgtm`, and `synapse` entries unchanged.

  ```json
  {
    "name": "blender",
    "version": "0.1.0",
    "description": "Diagnose a configured Blender MCP bridge and capture read-only scene snapshots.",
    "author": {
      "name": "Leonardo",
      "email": "leonardo.falk@hotmail.com"
    },
    "license": "UNLICENSED",
    "category": "productivity",
    "source": "./plugins/blender"
  }
  ```

- [ ] **Step 7: Register Blender in the Codex marketplace**

  Add this complete object as the final element of the existing `plugins` array
  in `.agents/plugins/marketplace.json`; preserve the existing marketplace
  object and the `newton`, `lgtm`, and `synapse` entries unchanged.

  ```json
  {
    "name": "blender",
    "version": "0.1.0",
    "description": "Diagnose a configured Blender MCP bridge and capture read-only scene snapshots.",
    "author": {
      "name": "Leonardo",
      "email": "leonardo.falk@hotmail.com"
    },
    "license": "UNLICENSED",
    "source": {
      "source": "local",
      "path": "./plugins/blender"
    },
    "policy": {
      "installation": "AVAILABLE",
      "authentication": "ON_INSTALL"
    },
    "category": "Productivity"
  }
  ```

- [ ] **Step 8: Run the focused contract test and confirm it passes**

  Run from the repository root:

  ```bash
  node --test plugins/blender/tests/plugin-contract.test.ts
  ```

  Expected output: exit code `0`, `# tests 1`, `# pass 1`, `# fail 0`, and a
  successful `All manifests valid.` result from the child validator.

- [ ] **Step 9: Run the repository marketplace validation**

  Run from the repository root:

  ```bash
  npm run validate
  ```

  Expected output: exit code `0`; it validates the Claude marketplace and
  `blender`, `lgtm`, `newton`, and `synapse` plugin manifests, then ends with:

  ```text
  Validating Codex marketplace manifest...
  Validating Hermes plugin manifests...
  All manifests valid.
  ```

- [ ] **Step 10: Inspect the staged scope**

  Run from the repository root:

  ```bash
  git status --short
  ```

  Expected output: changes only to the six paths in this task's frontmatter.
  Stop if an existing user change overlaps one of those paths; preserve it and
  report the overlap to the orchestrator instead of replacing it.

- [ ] **Step 11: Commit the verified plugin contract**

  Stage only this task's files and create one commit:

  ```bash
  git add .claude-plugin/marketplace.json .agents/plugins/marketplace.json plugins/blender/.claude-plugin/plugin.json plugins/blender/.codex-plugin/plugin.json plugins/blender/plugin.yaml plugins/blender/tests/plugin-contract.test.ts
  git commit -m "feat(blender): add marketplace plugin contract"
  ```

  Expected output: the commit succeeds and reports six changed paths. The
  resulting commit is the prerequisite for tasks 002–006.
