import { describe, it, expect, beforeEach, mock } from 'node:test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';

const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const ROOT_DIR = resolve(__dirname, '..');

describe('validateHermesManifests', () => {
  const testPluginDir = resolve(ROOT_DIR, 'plugins', 'test-hermes-plugin');
  const testPluginYaml = resolve(testPluginDir, 'plugin.yaml');

  beforeEach(() => {
    // Clean up any existing test plugin
    if (existsSync(testPluginDir)) {
      rmSync(testPluginDir, { recursive: true, force: true });
    }
    mkdirSync(testPluginDir, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(testPluginDir)) {
      rmSync(testPluginDir, { recursive: true, force: true });
    }
  });

  it('should pass for valid plugin.yaml', () => {
    const validYaml = `
name: test-hermes-plugin
version: 1.0.0
description: A test plugin for Hermes
author:
  name: Test Author
  email: test@example.com
license: MIT
manifest_version: 1
kind: standalone
skills:
  - ./skills/test
hooks:
  - ./hooks/hooks.json
mcp_servers:
  test-server:
    command: node
    args: [--no-warnings, ./scripts/mcp-server.ts]
    cwd: .
    transport: stdio
`;
    writeFileSync(testPluginYaml, validYaml.trim());

    // Import and test the validation function
    const { validateHermesManifests } = await import('../scripts/validate-marketplaces.ts');
    const errors = validateHermesManifests(['test-hermes-plugin']);
    
    expect(errors).toEqual([]);
  });

  it('should fail for missing required fields', () => {
    const invalidYaml = `
name: test-hermes-plugin
version: 1.0.0
# missing description, author, license, manifest_version, kind
`;
    writeFileSync(testPluginYaml, invalidYaml.trim());

    const { validateHermesManifests } = await import('../scripts/validate-marketplaces.ts');
    const errors = validateHermesManifests(['test-hermes-plugin']);
    
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some(e => e.includes('missing required field'))).toBe(true);
  });

  it('should fail for invalid kind', () => {
    const invalidYaml = `
name: test-hermes-plugin
version: 1.0.0
description: A test plugin for Hermes
author:
  name: Test Author
  email: test@example.com
license: MIT
manifest_version: 1
kind: invalid-kind
`;
    writeFileSync(testPluginYaml, invalidYaml.trim());

    const { validateHermesManifests } = await import('../scripts/validate-marketplaces.ts');
    const errors = validateHermesManifests(['test-hermes-plugin']);
    
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some(e => e.includes('kind must be one of'))).toBe(true);
  });

  it('should fail for mismatched name', () => {
    const invalidYaml = `
name: different-name
version: 1.0.0
description: A test plugin for Hermes
author:
  name: Test Author
  email: test@example.com
license: MIT
manifest_version: 1
kind: standalone
`;
    writeFileSync(testPluginYaml, invalidYaml.trim());

    const { validateHermesManifests } = await import('../scripts/validate-marketplaces.ts');
    const errors = validateHermesManifests(['test-hermes-plugin']);
    
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some(e => e.includes('name must match plugin directory'))).toBe(true);
  });

  it('should fail for invalid version format', () => {
    const invalidYaml = `
name: test-hermes-plugin
version: not-semver
description: A test plugin for Hermes
author:
  name: Test Author
  email: test@example.com
license: MIT
manifest_version: 1
kind: standalone
`;
    writeFileSync(testPluginYaml, invalidYaml.trim());

    const { validateHermesManifests } = await import('../scripts/validate-marketplaces.ts');
    const errors = validateHermesManifests(['test-hermes-plugin']);
    
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some(e => e.includes('version must be strict semver'))).toBe(true);
  });

  it('should fail for missing skill paths', () => {
    const invalidYaml = `
name: test-hermes-plugin
version: 1.0.0
description: A test plugin for Hermes
author:
  name: Test Author
  email: test@example.com
license: MIT
manifest_version: 1
kind: standalone
skills:
  - ./skills/nonexistent
`;
    writeFileSync(testPluginYaml, invalidYaml.trim());

    const { validateHermesManifests } = await import('../scripts/validate-marketplaces.ts');
    const errors = validateHermesManifests(['test-hermes-plugin']);
    
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some(e => e.includes('points to missing path'))).toBe(true);
  });

  it('should pass when plugin.yaml does not exist (optional)', () => {
    // Don't create plugin.yaml
    const { validateHermesManifests } = await import('../scripts/validate-marketplaces.ts');
    const errors = validateHermesManifests(['test-hermes-plugin']);
    
    expect(errors).toEqual([]);
  });

  it('should fail for invalid YAML syntax', () => {
    const invalidYaml = `
name: test-hermes-plugin
version: 1.0.0
description: A test plugin for Hermes
author:
  name: Test Author
  email: test@example.com
license: MIT
manifest_version: 1
kind: standalone
  invalid-indent: true
`;
    writeFileSync(testPluginYaml, invalidYaml.trim());

    const { validateHermesManifests } = await import('../scripts/validate-marketplaces.ts');
    const errors = validateHermesManifests(['test-hermes-plugin']);
    
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some(e => e.includes('must contain valid YAML'))).toBe(true);
  });
});