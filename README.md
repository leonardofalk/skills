# ai-marketplace

Leonardo's personal Claude Code plugin marketplace: a local-only git
repository conforming to Claude Code's native
`.claude-plugin/marketplace.json` schema.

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

Newton never writes implementation code; dispatched executors do.
Project-level settings live in an optional `newton.yml` at the
consuming project's root (size budgets, rewrite attempts,
commit-per-task, context-monitor threshold).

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
