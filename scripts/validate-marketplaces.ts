import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonMap = { [key: string]: JsonValue };

const ROOT_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const INSTALL_POLICIES = new Set(['NOT_AVAILABLE', 'AVAILABLE', 'INSTALLED_BY_DEFAULT']);
const AUTH_POLICIES = new Set(['ON_INSTALL', 'ON_USE']);
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

// Hermes plugin manifest schema
const HERMES_PLUGIN_KINDS = new Set(['standalone', 'model-provider', 'platform', 'dashboard']);
const HERMES_MANIFEST_VERSION = 1;
const HERMES_REQUIRED_FIELDS = ['name', 'version', 'description', 'author', 'license', 'manifest_version', 'kind'] as const;

function isObject(value: JsonValue | undefined): value is JsonMap {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOneOf(value: JsonValue | undefined, allowed: Set<string>): boolean {
  return typeof value === 'string' && allowed.has(value);
}

function readJsonObject(errors: string[], relativePath: string): JsonMap | null {
  const absolutePath = join(ROOT_DIR, relativePath);
  if (!existsSync(absolutePath)) {
    errors.push(`missing ${relativePath}`);
    return null;
  }

  let value: JsonValue;
  try {
    value = JSON.parse(readFileSync(absolutePath, 'utf8'));
  } catch (e) {
    errors.push(`${relativePath} must contain valid JSON: ${(e as Error).message}`);
    return null;
  }

  if (!isObject(value)) {
    errors.push(`${relativePath} must contain a JSON object`);
    return null;
  }

  return value;
}

function requireNestedString(errors: string[], payload: JsonMap, key: string, label: string): string | null {
  const value = payload[key];
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${label}.${key} must be a non-empty string`);
    return null;
  }
  return value;
}

function normalizeArchivePath(errors: string[], rawPath: JsonValue | undefined, label: string): string | null {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    errors.push(`${label} must be a non-empty relative path`);
    return null;
  }

  const normalized = posix.normalize(rawPath.replaceAll('\\', '/'));
  const withoutPrefix = normalized.replace(/^\.\//, '').replace(/\/+$/, '');
  if (
    withoutPrefix === '' ||
    withoutPrefix === '.' ||
    withoutPrefix === '..' ||
    withoutPrefix.startsWith('../') ||
    posix.isAbsolute(withoutPrefix)
  ) {
    errors.push(`${label} must stay inside the plugin archive`);
    return null;
  }

  return withoutPrefix;
}

function validateContractPath(
  errors: string[],
  pluginRoot: string,
  payload: JsonMap,
  key: string,
  expectedPath: string,
  label: string,
): void {
  if (payload[key] === undefined) return;

  const normalized = normalizeArchivePath(errors, payload[key], `${label}.${key}`);
  if (normalized !== expectedPath) {
    errors.push(`${label}.${key} must resolve to ${expectedPath}`);
    return;
  }

  const absolutePath = join(pluginRoot, normalized);
  if (!existsSync(absolutePath)) {
    errors.push(`${label}.${key} points to missing ${expectedPath}`);
  }
}

function validateOptionalHttpsUrl(errors: string[], payload: JsonMap, key: string, label: string): void {
  if (payload[key] === undefined) return;

  try {
    const parsed = new URL(payload[key] as string);
    if (parsed.protocol !== 'https:') throw new Error('not https');
  } catch {
    errors.push(`${label}.${key} must be an absolute https:// URL`);
  }
}

function validateAssetPath(errors: string[], pluginRoot: string, rawPath: JsonValue | undefined, label: string): void {
  const normalized = normalizeArchivePath(errors, rawPath, label);
  if (normalized === null) return;

  const absolutePath = resolve(pluginRoot, normalized);
  const relativePath = relative(pluginRoot, absolutePath);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    errors.push(`${label} must stay inside the plugin archive`);
    return;
  }

  if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
    errors.push(`${label} points to a missing file`);
  }
}

function validateMcpServers(errors: string[], value: JsonValue | undefined, label: string): void {
  if (!isObject(value)) {
    errors.push(`${label} must be an object`);
    return;
  }

  for (const [serverName, server] of Object.entries(value)) {
    if (serverName.trim() === '') errors.push(`${label} server names must be non-empty strings`);
    if (!isObject(server)) {
      errors.push(`${label}.${serverName} must be an object`);
      continue;
    }
    if (server.command !== undefined && (typeof server.command !== 'string' || server.command.trim() === '')) {
      errors.push(`${label}.${serverName}.command must be a non-empty string`);
    }
    if (server.url !== undefined && (typeof server.url !== 'string' || server.url.trim() === '')) {
      errors.push(`${label}.${serverName}.url must be a non-empty string`);
    }
    if (
      server.args !== undefined &&
      (!Array.isArray(server.args) || !server.args.every((arg) => typeof arg === 'string'))
    ) {
      errors.push(`${label}.${serverName}.args must be an array of strings`);
    }
    if (server.cwd !== undefined && (typeof server.cwd !== 'string' || server.cwd.trim() === '')) {
      errors.push(`${label}.${serverName}.cwd must be a non-empty string`);
    }
    if (
      server.env_vars !== undefined &&
      (!Array.isArray(server.env_vars) ||
        !server.env_vars.every((name) => typeof name === 'string' && name.trim() !== ''))
    ) {
      errors.push(`${label}.${serverName}.env_vars must be an array of non-empty strings`);
    }
  }
}

function validateCodexMarketplace(errors: string[], marketplace: JsonMap | null): Map<string, JsonMap> {
  const entriesByName = new Map<string, JsonMap>();
  if (marketplace === null) return entriesByName;

  requireNestedString(errors, marketplace, 'name', '.agents/plugins/marketplace.json');
  if (marketplace.interface !== undefined) {
    if (!isObject(marketplace.interface)) {
      errors.push('.agents/plugins/marketplace.json.interface must be an object');
    } else if (
      marketplace.interface.displayName !== undefined &&
      (typeof marketplace.interface.displayName !== 'string' || marketplace.interface.displayName.trim() === '')
    ) {
      errors.push('.agents/plugins/marketplace.json.interface.displayName must be a non-empty string');
    }
  }

  if (!Array.isArray(marketplace.plugins)) {
    errors.push('.agents/plugins/marketplace.json.plugins must be an array');
    return entriesByName;
  }

  marketplace.plugins.forEach((entry, index) => {
    const label = `.agents/plugins/marketplace.json.plugins[${index}]`;
    if (!isObject(entry)) {
      errors.push(`${label} must be an object`);
      return;
    }

    const pluginName = requireNestedString(errors, entry, 'name', label);
    if (pluginName !== null) {
      if (entriesByName.has(pluginName)) errors.push(`${label}.name duplicates Codex marketplace entry ${pluginName}`);
      entriesByName.set(pluginName, entry);
    }

    if (!isObject(entry.source)) {
      errors.push(`${label}.source must be an object`);
    } else {
      if (entry.source.source !== 'local') errors.push(`${label}.source.source must be local`);
      if (pluginName !== null && entry.source.path !== `./plugins/${pluginName}`) {
        errors.push(`${label}.source.path must be ./plugins/${pluginName}`);
      }
    }

    if (!isObject(entry.policy)) {
      errors.push(`${label}.policy must be an object`);
    } else {
      if (!isOneOf(entry.policy.installation, INSTALL_POLICIES)) {
        errors.push(`${label}.policy.installation must be one of ${Array.from(INSTALL_POLICIES).join(', ')}`);
      }
      if (!isOneOf(entry.policy.authentication, AUTH_POLICIES)) {
        errors.push(`${label}.policy.authentication must be one of ${Array.from(AUTH_POLICIES).join(', ')}`);
      }
      if (
        entry.policy.products !== undefined &&
        (!Array.isArray(entry.policy.products) ||
          !entry.policy.products.every((product) => typeof product === 'string' && product.trim() !== ''))
      ) {
        errors.push(`${label}.policy.products must be an array of non-empty strings when present`);
      }
    }

    requireNestedString(errors, entry, 'category', label);
  });

  return entriesByName;
}

function validateCodexPluginManifest(errors: string[], pluginName: string, manifest: JsonMap, manifestPath: string): void {
  const pluginRoot = join(ROOT_DIR, 'plugins', pluginName);
  const allowedFields = new Set([
    'id',
    'name',
    'version',
    'description',
    'skills',
    'apps',
    'mcpServers',
    'interface',
    'author',
    'homepage',
    'repository',
    'license',
    'keywords',
  ]);
  for (const field of Object.keys(manifest).sort()) {
    if (!allowedFields.has(field)) errors.push(`${manifestPath}.${field} is not accepted by Codex plugin validation`);
  }

  const manifestName = requireNestedString(errors, manifest, 'name', manifestPath);
  if (manifestName !== null && manifestName !== pluginName) {
    errors.push(`${manifestPath}.name must match plugin directory ${pluginName}`);
  }

  const version = requireNestedString(errors, manifest, 'version', manifestPath);
  if (version !== null && !SEMVER_PATTERN.test(version)) errors.push(`${manifestPath}.version must be strict semver`);
  requireNestedString(errors, manifest, 'description', manifestPath);

  if (!isObject(manifest.author)) {
    errors.push(`${manifestPath}.author must be an object`);
  } else {
    requireNestedString(errors, manifest.author, 'name', `${manifestPath}.author`);
    if (
      manifest.author.email !== undefined &&
      (typeof manifest.author.email !== 'string' || manifest.author.email.trim() === '')
    ) {
      errors.push(`${manifestPath}.author.email must be a non-empty string when present`);
    }
    validateOptionalHttpsUrl(errors, manifest.author, 'url', `${manifestPath}.author`);
  }

  validateContractPath(errors, pluginRoot, manifest, 'skills', 'skills', manifestPath);
  validateContractPath(errors, pluginRoot, manifest, 'apps', '.app.json', manifestPath);

  if (manifest.mcpServers !== undefined) {
    if (typeof manifest.mcpServers === 'string') {
      validateContractPath(errors, pluginRoot, manifest, 'mcpServers', '.mcp.json', manifestPath);
      const mcpManifest = readJsonObject(errors, posix.join('plugins', pluginName, '.mcp.json'));
      if (mcpManifest !== null) validateMcpServers(errors, mcpManifest.mcpServers, `${manifestPath}.mcpServers`);
    } else {
      validateMcpServers(errors, manifest.mcpServers, `${manifestPath}.mcpServers`);
    }
  }

  validateOptionalHttpsUrl(errors, manifest, 'homepage', manifestPath);
  validateOptionalHttpsUrl(errors, manifest, 'repository', manifestPath);

  if (
    manifest.keywords !== undefined &&
    (!Array.isArray(manifest.keywords) ||
      !manifest.keywords.every((keyword) => typeof keyword === 'string' && keyword.trim() !== ''))
  ) {
    errors.push(`${manifestPath}.keywords must be an array of non-empty strings when present`);
  }

  if (!isObject(manifest.interface)) {
    errors.push(`${manifestPath}.interface must be an object`);
    return;
  }

  const interfaceFields = new Set([
    'displayName',
    'shortDescription',
    'longDescription',
    'developerName',
    'category',
    'capabilities',
    'websiteURL',
    'privacyPolicyURL',
    'termsOfServiceURL',
    'brandColor',
    'composerIcon',
    'logo',
    'logoDark',
    'screenshots',
    'defaultPrompt',
    'default_prompt',
  ]);
  for (const field of Object.keys(manifest.interface).sort()) {
    if (!interfaceFields.has(field)) {
      errors.push(`${manifestPath}.interface.${field} is not accepted by Codex plugin validation`);
    }
  }

  for (const field of ['displayName', 'shortDescription', 'longDescription', 'developerName', 'category']) {
    requireNestedString(errors, manifest.interface, field, `${manifestPath}.interface`);
  }

  if (
    !Array.isArray(manifest.interface.capabilities) ||
    !manifest.interface.capabilities.every(
      (capability) => typeof capability === 'string' && capability.trim() !== '',
    )
  ) {
    errors.push(`${manifestPath}.interface.capabilities must be an array of non-empty strings`);
  }

  const defaultPrompt = manifest.interface.defaultPrompt ?? manifest.interface.default_prompt;
  if (
    !Array.isArray(defaultPrompt) ||
    defaultPrompt.length === 0 ||
    defaultPrompt.length > 3 ||
    !defaultPrompt.every((prompt) => typeof prompt === 'string' && prompt.trim() !== '' && prompt.length <= 128)
  ) {
    errors.push(
      `${manifestPath}.interface.defaultPrompt must be 1-3 non-empty strings of 128 characters or fewer`,
    );
  }

  for (const field of ['websiteURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
    validateOptionalHttpsUrl(errors, manifest.interface, field, `${manifestPath}.interface`);
  }

  if (
    manifest.interface.brandColor !== undefined &&
    (typeof manifest.interface.brandColor !== 'string' ||
      !/^#[0-9A-Fa-f]{6}$/.test(manifest.interface.brandColor))
  ) {
    errors.push(`${manifestPath}.interface.brandColor must use #RRGGBB`);
  }

  for (const field of ['composerIcon', 'logo', 'logoDark']) {
    if (manifest.interface[field] !== undefined) {
      validateAssetPath(errors, pluginRoot, manifest.interface[field], `${manifestPath}.interface.${field}`);
    }
  }

  if (manifest.interface.screenshots !== undefined) {
    if (!Array.isArray(manifest.interface.screenshots)) {
      errors.push(`${manifestPath}.interface.screenshots must be an array`);
    } else {
      manifest.interface.screenshots.forEach((screenshot, index) => {
        validateAssetPath(errors, pluginRoot, screenshot, `${manifestPath}.interface.screenshots[${index}]`);
      });
    }
  }
}

function validateSharedMetadata(errors: string[], pluginName: string, claudeManifest: JsonMap, codexManifest: JsonMap): void {
  for (const field of ['name', 'version', 'description', 'license']) {
    if (claudeManifest[field] !== codexManifest[field]) {
      errors.push(`plugins/${pluginName} ${field} must match between Claude and Codex plugin manifests`);
    }
  }

  if (JSON.stringify(claudeManifest.author) !== JSON.stringify(codexManifest.author)) {
    errors.push(`plugins/${pluginName} author must match between Claude and Codex plugin manifests`);
  }
}

function validatePluginCoverage(
  errors: string[],
  pluginNames: string[],
  claudeMarketplace: JsonMap | null,
  codexEntriesByName: Map<string, JsonMap>,
): void {
  const claudeEntriesByName = new Map<string, JsonMap>();
  if (claudeMarketplace !== null && Array.isArray(claudeMarketplace.plugins)) {
    for (const entry of claudeMarketplace.plugins) {
      if (isObject(entry) && typeof entry.name === 'string') claudeEntriesByName.set(entry.name, entry);
    }
  }

  for (const pluginName of pluginNames) {
    const claudeManifestPath = posix.join('plugins', pluginName, '.claude-plugin', 'plugin.json');
    const codexManifestPath = posix.join('plugins', pluginName, '.codex-plugin', 'plugin.json');
    const claudeManifest = readJsonObject(errors, claudeManifestPath);
    const codexManifest = readJsonObject(errors, codexManifestPath);

    if (!claudeEntriesByName.has(pluginName)) errors.push(`missing Claude marketplace entry for plugin ${pluginName}`);
    if (!codexEntriesByName.has(pluginName)) errors.push(`missing Codex marketplace entry for plugin ${pluginName}`);

    const codexEntry = codexEntriesByName.get(pluginName);
    const codexSource = codexEntry !== undefined && isObject(codexEntry.source) ? codexEntry.source : null;
    if (codexEntry !== undefined && codexSource?.path !== `./plugins/${pluginName}`) {
      errors.push(`Codex marketplace entry ${pluginName} must point to ./plugins/${pluginName}`);
    }

    if (codexManifest !== null) {
      validateCodexPluginManifest(errors, pluginName, codexManifest, codexManifestPath);
      if (
        codexEntry !== undefined &&
        isObject(codexManifest.interface) &&
        codexEntry.category !== codexManifest.interface.category
      ) {
        errors.push(`Codex marketplace entry ${pluginName} category must match plugin interface.category`);
      }
    }
    if (claudeManifest !== null && codexManifest !== null) {
      validateSharedMetadata(errors, pluginName, claudeManifest, codexManifest);
    }
  }

  for (const pluginName of codexEntriesByName.keys()) {
    if (!pluginNames.includes(pluginName)) {
      errors.push(`Codex marketplace entry ${pluginName} has no matching plugins/${pluginName} directory`);
    }
  }
}

function runClaudeValidate(targetPath: string): number {
  const result = spawnSync('claude', ['plugin', 'validate', '--strict', targetPath], { stdio: 'inherit' });
  if (result.error) {
    console.error(`failed to run claude CLI: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

function validateClaudeManifests(pluginNames: string[]): number {
  console.log('Validating Claude marketplace manifest...');
  let exitCode = runClaudeValidate(ROOT_DIR);
  if (exitCode !== 0) return exitCode;

  for (const pluginName of pluginNames) {
    console.log(`Validating Claude plugin: ${pluginName}`);
    exitCode = runClaudeValidate(join(ROOT_DIR, 'plugins', pluginName));
    if (exitCode !== 0) return exitCode;
  }

  return 0;
}

function validateCodexManifests(pluginNames: string[]): string[] {
  console.log('Validating Codex marketplace manifest...');
  const errors: string[] = [];
  const claudeMarketplace = readJsonObject(errors, '.claude-plugin/marketplace.json');
  const codexMarketplace = readJsonObject(errors, '.agents/plugins/marketplace.json');
  const codexEntriesByName = validateCodexMarketplace(errors, codexMarketplace);
  validatePluginCoverage(errors, pluginNames, claudeMarketplace, codexEntriesByName);
  return errors;
}

function validateHermesPluginManifest(errors: string[], pluginName: string, manifest: JsonMap, manifestPath: string): void {
  const pluginRoot = join(ROOT_DIR, 'plugins', pluginName);
  
  // Check required fields
  for (const field of HERMES_REQUIRED_FIELDS) {
    if (manifest[field] === undefined) {
      errors.push(`${manifestPath} missing required field: ${field}`);
    }
  }
  
  // Validate manifest_version
  if (manifest.manifest_version !== undefined) {
    if (typeof manifest.manifest_version !== 'number' || manifest.manifest_version !== HERMES_MANIFEST_VERSION) {
      errors.push(`${manifestPath}.manifest_version must be ${HERMES_MANIFEST_VERSION}`);
    }
  }
  
  // Validate kind
  if (manifest.kind !== undefined) {
    if (typeof manifest.kind !== 'string' || !HERMES_PLUGIN_KINDS.has(manifest.kind)) {
      errors.push(`${manifestPath}.kind must be one of: ${Array.from(HERMES_PLUGIN_KINDS).join(', ')}`);
    }
  }
  
  // Validate name matches directory
  if (manifest.name !== undefined && manifest.name !== pluginName) {
    errors.push(`${manifestPath}.name must match plugin directory ${pluginName}`);
  }
  
  // Validate version is semver
  if (manifest.version !== undefined) {
    if (typeof manifest.version !== 'string' || !SEMVER_PATTERN.test(manifest.version)) {
      errors.push(`${manifestPath}.version must be strict semver`);
    }
  }
  
  // Validate author object
  if (manifest.author !== undefined) {
    if (!isObject(manifest.author)) {
      errors.push(`${manifestPath}.author must be an object`);
    } else {
      if (typeof manifest.author.name !== 'string' || manifest.author.name.trim() === '') {
        errors.push(`${manifestPath}.author.name must be a non-empty string`);
      }
      if (manifest.author.email !== undefined && (typeof manifest.author.email !== 'string' || manifest.author.email.trim() === '')) {
        errors.push(`${manifestPath}.author.email must be a non-empty string when present`);
      }
    }
  }
  
  // Validate license
  if (manifest.license !== undefined && (typeof manifest.license !== 'string' || manifest.license.trim() === '')) {
    errors.push(`${manifestPath}.license must be a non-empty string`);
  }
  
  // Validate skills array if present
  if (manifest.skills !== undefined) {
    if (!Array.isArray(manifest.skills)) {
      errors.push(`${manifestPath}.skills must be an array`);
    } else {
      for (const [index, skillPath] of manifest.skills.entries()) {
        if (typeof skillPath !== 'string') {
          errors.push(`${manifestPath}.skills[${index}] must be a string`);
          continue;
        }
        const absolutePath = join(pluginRoot, skillPath);
        if (!existsSync(absolutePath)) {
          errors.push(`${manifestPath}.skills[${index}] points to missing path: ${skillPath}`);
        }
      }
    }
  }
  
  // Validate hooks array if present
  if (manifest.hooks !== undefined) {
    if (!Array.isArray(manifest.hooks)) {
      errors.push(`${manifestPath}.hooks must be an array`);
    } else {
      for (const [index, hookPath] of manifest.hooks.entries()) {
        if (typeof hookPath !== 'string') {
          errors.push(`${manifestPath}.hooks[${index}] must be a string`);
          continue;
        }
        const absolutePath = join(pluginRoot, hookPath);
        if (!existsSync(absolutePath)) {
          errors.push(`${manifestPath}.hooks[${index}] points to missing path: ${hookPath}`);
        }
      }
    }
  }
  
  // Validate mcp_servers if present
  if (manifest.mcp_servers !== undefined) {
    if (!isObject(manifest.mcp_servers)) {
      errors.push(`${manifestPath}.mcp_servers must be an object`);
    } else {
      for (const [serverName, serverConfig] of Object.entries(manifest.mcp_servers)) {
        if (!isObject(serverConfig)) {
          errors.push(`${manifestPath}.mcp_servers.${serverName} must be an object`);
          continue;
        }
        if (serverConfig.command !== undefined && (typeof serverConfig.command !== 'string' || serverConfig.command.trim() === '')) {
          errors.push(`${manifestPath}.mcp_servers.${serverName}.command must be a non-empty string`);
        }
        if (serverConfig.args !== undefined && (!Array.isArray(serverConfig.args) || !serverConfig.args.every((arg: JsonValue) => typeof arg === 'string'))) {
          errors.push(`${manifestPath}.mcp_servers.${serverName}.args must be an array of strings`);
        }
        if (serverConfig.cwd !== undefined && (typeof serverConfig.cwd !== 'string' || serverConfig.cwd.trim() === '')) {
          errors.push(`${manifestPath}.mcp_servers.${serverName}.cwd must be a non-empty string`);
        }
        if (serverConfig.transport !== undefined && !['stdio', 'streamable_http'].includes(serverConfig.transport)) {
          errors.push(`${manifestPath}.mcp_servers.${serverName}.transport must be 'stdio' or 'streamable_http'`);
        }
      }
    }
  }
}

export async function validateHermesManifests(pluginNames: string[]): Promise<string[]> {
  console.log('Validating Hermes plugin manifests...');
  const errors: string[] = [];
  let yaml: any;
  
  try {
    yaml = await import('yaml');
  } catch (e) {
    errors.push('yaml package not available - cannot validate plugin.yaml files');
    return errors;
  }
  
  for (const pluginName of pluginNames) {
    const manifestPath = posix.join('plugins', pluginName, 'plugin.yaml');
    const absolutePath = join(ROOT_DIR, 'plugins', pluginName, 'plugin.yaml');
    
    if (!existsSync(absolutePath)) {
      // Optional: warn but don't fail - plugin.yaml is optional for Hermes compatibility
      console.log(`  [info] ${pluginName}: no plugin.yaml found (optional)`);
      continue;
    }
    
    let manifest: JsonMap;
    try {
      const content = readFileSync(absolutePath, 'utf8');
      manifest = yaml.parse(content) as JsonMap;
    } catch (e) {
      errors.push(`${manifestPath} must contain valid YAML: ${(e as Error).message}`);
      continue;
    }
    
    if (!isObject(manifest)) {
      errors.push(`${manifestPath} must contain a YAML object`);
      continue;
    }
    
    validateHermesPluginManifest(errors, pluginName, manifest, manifestPath);
  }
  
  return errors;
}

export async function main(): Promise<number> {
  const pluginNames = readdirSync(join(ROOT_DIR, 'plugins'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const claudeExitCode = validateClaudeManifests(pluginNames);
  if (claudeExitCode !== 0) return claudeExitCode;

  const codexErrors = validateCodexManifests(pluginNames);
  if (codexErrors.length > 0) {
    console.error('Codex marketplace validation failed:');
    for (const error of codexErrors) console.error(`- ${error}`);
    return 1;
  }

  const hermesErrors = await validateHermesManifests(pluginNames);
  if (hermesErrors.length > 0) {
    console.error('Hermes plugin manifest validation failed:');
    for (const error of hermesErrors) console.error(`- ${error}`);
    return 1;
  }

  console.log('All manifests valid.');
  return 0;
}

if (import.meta.main) {
  main().then(code => process.exit(code)).catch(e => {
    console.error(e);
    process.exit(1);
  });
}
