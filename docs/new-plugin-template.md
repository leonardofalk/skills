# New Hermes Plugin Template

Use this template when creating a new plugin for this marketplace that should be Hermes-compatible.

## Required Files

Each plugin needs:
1. `plugins/<name>/plugin.yaml` - Hermes plugin manifest
2. `plugins/<name>/.claude-plugin/plugin.json` - Claude plugin manifest
3. `plugins/<name>/.codex-plugin/plugin.json` - Codex plugin manifest

## plugin.yaml Template

```yaml
name: <plugin-name>           # Must match directory name
version: 0.1.0                # Semver
description: One-line description of what this plugin does
author:
  name: Your Name
  email: your@email.com
license: MIT                  # Or UNLICENSED
manifest_version: 1           # Must be 1
kind: standalone              # standalone | model-provider | platform | dashboard
skills:
  - ./skills/<skill-name>     # Optional: paths to skill directories
hooks:
  - ./hooks/hooks.json        # Optional: hook configuration
mcp_servers:                  # Optional: MCP server definitions
  <server-name>:
    command: node
    args: [--no-warnings, ./scripts/mcp-server.ts]
    cwd: .
    transport: stdio          # stdio | streamable_http
```

## .claude-plugin/plugin.json Template

```json
{
  "name": "<plugin-name>",
  "description": "One-line description of what this plugin does",
  "version": "0.1.0",
  "author": {
    "name": "Your Name",
    "email": "your@email.com"
  },
  "license": "MIT",
  "skills": "./skills/",
  "interface": {
    "displayName": "<Display Name>",
    "shortDescription": "Short description for UI",
    "longDescription": "Longer description",
    "developerName": "Your Name",
    "category": "Productivity",
    "capabilities": ["Interactive", "Write"],
    "defaultPrompt": [
      "Example prompt 1",
      "Example prompt 2"
    ]
  }
}
```

## .codex-plugin/plugin.json Template

```json
{
  "name": "<plugin-name>",
  "description": "One-line description of what this plugin does",
  "version": "0.1.0",
  "author": {
    "name": "Your Name",
    "email": "your@email.com"
  },
  "license": "MIT",
  "skills": "./skills/",
  "interface": {
    "displayName": "<Display Name>",
    "shortDescription": "Short description for UI",
    "longDescription": "Longer description",
    "developerName": "Your Name",
    "category": "Productivity",
    "capabilities": ["Interactive", "Write"],
    "defaultPrompt": [
      "Example prompt 1",
      "Example prompt 2"
    ]
  },
  "mcpServers": {
    "<server-name>": {
      "command": "node",
      "args": ["--no-warnings", "./scripts/mcp-server.ts"],
      "cwd": ".",
      "transport": "stdio"
    }
  }
}
```

## Marketplace Registration

After creating the plugin files, add entries to:
- `.claude-plugin/marketplace.json`
- `.agents/plugins/marketplace.json`

## Validation

Run `npm run validate` to verify all three manifests are correct and in sync.

## Skills

If your plugin includes skills, each skill should be in:
- `plugins/<name>/skills/<skill-name>/SKILL.md`

Follow the Hermes skill authoring conventions (see `~/.hermes/skills/software-development/hermes-agent-skill-authoring/SKILL.md`).