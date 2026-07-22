# ai-marketplace

Leonardo's personal Claude Code plugin marketplace: a local-only git
repository conforming to Claude Code's native
`.claude-plugin/marketplace.json` schema.

## Requirements

- **Node ≥ 24.** Newton's scripts (`plugins/newton/scripts/`) are
  zero-dependency TypeScript, executed directly — `node --test
  plugins/newton/tests/*.test.ts` (see `Makefile`) and `node
  --no-warnings <file>.ts` (see `plugins/newton/.mcp.json`) — with
  no build step and no transpiler, relying on Node's native
  TypeScript type stripping. This repo has no root `package.json`
  and no `.nvmrc`; `plugins/newton/package.json` sets only `name`,
  `private`, and `type: module`, with no `engines` field. The Node
  ≥ 24 figure is not invented here: it is the same number already
  used later in this README's Testing section and stated
  consistently across every plan overview under `.ai/specs/` that
  designed this codebase (for example
  `.ai/specs/2026-07-19-newton-planning-core/000-overview.md` and
  `.ai/specs/2026-07-20-newton-knowledge-server/000-overview.md`).
  This section exists so that requirement is visible before a
  reader reaches the Testing section, not to change what the
  requirement is.
- **Claude Code.** This repository is a Claude Code plugin
  marketplace. The `claude` CLI's `plugin marketplace` and `plugin
  install` subcommands, used under One-time setup and Installing
  Newton below, are how it is consumed.

## Project Structure

```
ai-marketplace/
├── .ai/
│   └── specs/                   Newton plan files (brainstorm/plan/work output)
│       └── YYYY-MM-DD-{slug}/   one dated directory per plan
│           ├── 000-overview.md  task-independent design doc
│           └── NNN-{slug}.md    one file per task
├── .claude-plugin/
│   └── marketplace.json         marketplace manifest listing this repo's plugins
├── .newton/                     runtime-only, gitignored (see .gitignore);
│                                 created on first index build, holds
│                                 knowledge.db (newton-knowledge's SQLite store)
├── plugins/
│   └── newton/                  the Newton plugin
│       ├── .claude-plugin/plugin.json   plugin manifest
│       ├── .mcp.json                    registers the newton-knowledge MCP server
│       ├── hooks/hooks.json             plugin-level lifecycle hooks
│       ├── scripts/                     deterministic TypeScript script layer
│       │   └── lib/                     the ≥95%-covered core (config, plan,
│       │                                 dag, indexer, search, store, tools, ...)
│       ├── skills/                      brainstorm/, plan/, work/ — one
│       │                                 SKILL.md plus references/ each
│       └── tests/                       node --test suite, one file per lib module
├── scripts/
│   ├── hooks/pre-commit          installed by `make install` to run
│   │                              `make validate` pre-commit
│   └── validate-plugins.sh       strict manifest validation used by `make validate`
├── AGENTS.md                     includes README.md and .ai/rules/code-style.md
├── CLAUDE.md                     single-line @AGENTS.md cascade include
├── Makefile                      validate / install / test targets
└── README.md                     this file
```

## One-time setup

```bash
make install
```

This points `core.hooksPath` at `scripts/hooks` so every commit runs
`make validate` (manifest validation) via the pre-commit hook. It is not
run automatically by a bare `make` — a bare `make` must never mutate git
config as a side effect.

## Adding this marketplace to Claude Code

```bash
claude plugin marketplace add /home/leonardo/projects/ai-marketplace
```

## Installing Newton

```bash
claude plugin install newton
```

Newton is a planning framework with three skills and a shared
deterministic script layer:

- `newton:brainstorm` — interviews you one question at a time and
  produces an approved plan overview (`000-overview.md`) under
  `.ai/specs/`, including per-plan lifecycle hooks and custom
  executors.
- `newton:plan` — fans out one writer subagent per task, verifies
  with a deterministic lint (`scripts/lint-plan.ts`) plus per-task
  verifier agents, and flips the plan to `ready`.
- `newton:work` — computes dispatch waves from the task DAG, runs
  executor subagents in parallel with `before_task`/`after_task`
  hooks, isolates failures, commits per task, and reports once at
  the end.
- **Cross-plan prerequisites** — a plan's `000-overview.md` can
  declare `prerequisites: [<exact .ai/specs folder name>, ...]`.
  `plugins/newton/scripts/lib/prerequisites.ts`'s
  `checkPrerequisites()` is wired into `scripts/lint-plan.ts`, which
  runs in both `newton:plan`'s deterministic-lint step and
  `newton:work`'s entry gate, refusing loudly if a named
  prerequisite plan isn't `status: done` yet and naming the blocking
  plan and its current status in the lint output. An unmet
  prerequisite blocks a plan from ever reaching `ready`, not just
  from being delivered. Only `newton:brainstorm` is exempt, since it
  never invokes `lint-plan.ts`.

Newton never writes implementation code; dispatched executors do.
Project-level settings live in an optional `newton.yml` at the
consuming project's root (size budgets, rewrite attempts,
commit-per-task, context-monitor threshold).

No `newton.yml` file is checked into this repo —
`plugins/newton/scripts/lib/config.ts`'s `loadConfig()` catches
`ENOENT` on that path and falls back to `defaultConfig()`, so an
absent file is a supported, fully-defaulted state rather than an
error. The example below is exactly that default, spelled out as a
real `newton.yml` you can drop in and edit selectively —
`mergeConfig()` only overrides the keys you set and keeps the rest
at these defaults:

```yaml
plan:
  task_size:
    warn_kb: 16
    fail_kb: 32
  rewrite_attempts: 2
work:
  commit_per_task: true
context_monitor:
  warn_at: 0.5
knowledge:
  roots:
    - .
  exclude_dirs:
    - node_modules
    - .git
    - .newton
    - dist
    - build
  chunk_lines: 60
  chunk_overlap: 10
  default_top_k: 8
```

## Knowledge retrieval (newton-knowledge)

Newton ships an MCP server, `newton-knowledge`, indexing this repo's
code, docs, and `.ai/specs` plans into hybrid full-text + knowledge-
graph search (`search`, `get_entity`, `traverse`, `reindex`,
`status`). Claude Code sessions with the Newton plugin installed get
it automatically via `plugins/newton/.mcp.json`.

**It is not Newton-exclusive.** Any MCP-capable AI coding tool — a
Codex session, a different Claude Code project, a custom agent
harness — can attach to the same process independently:

```json
{
  "mcpServers": {
    "newton-knowledge": {
      "type": "stdio",
      "command": "node",
      "args": ["--no-warnings", "/absolute/path/to/plugins/newton/scripts/mcp-server.ts"]
    }
  }
}
```

Works with or without the rest of Newton: a repo with no `.ai/specs`
plans still gets full BM25 search over indexed files, just no
`plan:`/`task:` graph nodes.

## Adding a future plugin

1. Create a new `plugins/<name>/` directory with its own
   `.claude-plugin/plugin.json`.
2. Add a new entry for it in the root `.claude-plugin/marketplace.json`.
3. Run `make validate` to confirm both manifests are valid.

## Validation

```bash
make validate
```

Runs `claude plugin validate --strict` against the marketplace root and
every plugin directory. Fails loudly and immediately on the first bad
manifest — `set -euo pipefail` means the real `claude` exit code and
error message reach the terminal unmodified.

## Testing

```bash
make test
```

Runs Newton's unit/integration suite via `node --test` (Node ≥ 24,
native TypeScript type stripping) with a ≥95% line/function coverage
gate over `plugins/newton/scripts/lib/`.
