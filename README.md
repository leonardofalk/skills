# Skills

> Leonardo Falk's personal agent plugins marketplace.

The independent [SDLC plugin](plugins/sdlc/README.md) supports a squad's Jira
demand lifecycle through a GitHub PR, with refinement, shared context, resumption,
and learning. It uses Jira MCP and GitHub CLI without depending on other plugins.

## Project Structure

```
skills/
├── .ai/
│   └── rules/                   repository rules
├── .claude-plugin/
│   └── marketplace.json         Claude marketplace manifest listing this repo's plugins
├── .agents/
│   └── plugins/
│       └── marketplace.json     Codex marketplace manifest listing this repo's plugins
├── .newton/
│   ├── specs/                   current home of Newton plan files
│   │   └── YYYY-MM-DD-{slug}/   one dated directory per plan
│   │       ├── 000-overview.md  task-independent design doc
│   │       └── NNN-{slug}.md    one file per task
│   ├── config.json              settings + global hooks
│   ├── tmp/
│   │   └── scripts/<plan-slug>/ Newton-generated guard-rail scripts
│   │                             (untracked; deleted once the plan reaches status: done)
│   └── db/
│       └── knowledge.sqlite     newton-knowledge's SQLite store (untracked)
├── plugins/
│   └── newton/                  the Newton plugin
│       ├── .claude-plugin/plugin.json   Claude plugin manifest
│       ├── .codex-plugin/plugin.json    Codex plugin manifest
│       ├── .mcp.json                    registers the newton-knowledge MCP server
│       ├── hooks/hooks.json             plugin-level lifecycle hooks
│       ├── scripts/                     deterministic TypeScript script layer
│       │   ├── lib/                     the ≥95%-covered core: paths,
│       │   │                             config, plan, dag, hook-runner,
│       │   │                             guardrails, indexer, search,
│       │   │                             store, tools, ...
│       │   ├── run-hooks.ts             hook-tier merge + execution CLI
│       │   ├── session-start.ts         SessionStart reindex + digest CLI
│       │   └── recall.ts                phase-boundary knowledge recall CLI
│       ├── skills/                      brainstorm/, plan/, work/ — one SKILL.md plus references/ each
│       └── tests/                       node --test suite, one file per lib module
├── scripts/
│   ├── hooks/pre-commit          installed by `npm run hooks` to install pre-commit
│   └── validate-marketplaces.ts  strict manifest validation used by `npm run validate`
├── AGENTS.md                     all agents must read first file
├── package.json                  Scripts, packages and main project manifest
└── README.md                     this file
```

## Development Setup

```bash
npm run hooks
```

This points `core.hooksPath` at `scripts/hooks` so every commit runs `npm run validate` (Claude and Codex manifest validation) via the pre-commit hook.

## Installation

### Claude

```bash
claude plugin marketplace add leonardofalk/skills
```

## Codex

```bash
codex plugin marketplace add leonardofalk/skills
```

## Adding a future plugin

1. Create a new `plugins/<name>/` directory with its own
   `.claude-plugin/plugin.json`.
2. Add a new entry for it in the root `.claude-plugin/marketplace.json`.
3. Run `npm run validate` to confirm both manifests are valid.

## Validation

```bash
npm run validate
```

Runs `claude plugin validate --strict` against the marketplace root and
every plugin directory first, failing loudly and immediately on the
first bad manifest — the real `claude` exit code and error message
reach the terminal unmodified. Once every Claude manifest passes, it
validates the Codex marketplace manifest and every plugin's
`.codex-plugin/plugin.json` (schema, contract paths, shared metadata
against the Claude manifest), collecting and reporting all Codex
errors together rather than stopping at the first one. Finally, it
validates Hermes `plugin.yaml` manifests for each plugin (required
fields, kind, semver, skills/hooks/mcp_servers paths).

## Hermes Plugin Compatibility

This marketplace also serves as a **Hermes plugin marketplace**. Each plugin includes a `plugin.yaml` manifest that Hermes' plugin installer understands.

### Hermes Installation

```bash
# Install plugins directly
hermes plugins install leonardofalk/skills/plugins/newton
hermes plugins install leonardofalk/skills/plugins/lgtm
hermes plugins install leonardofalk/skills/plugins/synapse

# Enable and restart gateway
hermes plugins enable newton
hermes plugins enable lgtm
hermes plugins enable synapse
hermes gateway restart
```

### Skills Hub (GitHub Tap)

Add this repo as a skill tap to browse/install individual skills:

```bash
hermes skills tap add leonardofalk/skills
hermes skills browse --source github
hermes skills install newton-init
```

## Adding a future plugin

1. Create a new `plugins/<name>/` directory with its own
   `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, and `plugin.yaml`.
2. Add a new entry for it in the root `.claude-plugin/marketplace.json`
   and `.agents/plugins/marketplace.json`.
3. Run `npm run validate` to confirm all three manifests are valid.
Runs Newton's unit/integration suite via `node --test` (Node ≥ 24,
native TypeScript type stripping) with a ≥95% line/function coverage
gate over `plugins/newton/scripts/lib/`.
