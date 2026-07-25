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
│   └── specs/                   legacy plan archive, read-only — see the
│                                 note below; new plans no longer land here
├── .claude-plugin/
│   └── marketplace.json         marketplace manifest listing this repo's plugins
├── .newton/
│   ├── specs/                   current home of Newton plan files (tracked;
│   │                             brainstorm/plan/work output)
│   │   └── YYYY-MM-DD-{slug}/   one dated directory per plan
│   │       ├── 000-overview.md  task-independent design doc
│   │       └── NNN-{slug}.md    one file per task
│   ├── config.json              settings + global hooks (tracked)
│   ├── tmp/
│   │   └── scripts/<plan-slug>/ Newton-generated guard-rail scripts
│   │                             (gitignored; deleted once the plan
│   │                             reaches status: done)
│   └── db/
│       └── knowledge.sqlite     newton-knowledge's SQLite store
│                                 (gitignored; created on first index build)
├── plugins/
│   └── newton/                  the Newton plugin
│       ├── .claude-plugin/plugin.json   plugin manifest
│       ├── .mcp.json                    registers the newton-knowledge MCP server
│       ├── hooks/hooks.json             plugin-level lifecycle hooks,
│       │                                 including SessionStart → session-start.ts
│       ├── scripts/                     deterministic TypeScript script layer
│       │   ├── lib/                     the ≥95%-covered core: paths,
│       │   │                             config, plan, dag, hook-runner,
│       │   │                             guardrails, indexer, search,
│       │   │                             store, tools, ...
│       │   ├── run-hooks.ts             hook-tier merge + execution CLI
│       │   ├── session-start.ts         SessionStart reindex + digest CLI
│       │   └── recall.ts                phase-boundary knowledge recall CLI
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

> **Legacy plan archive.** The plan directories under `.ai/specs/` —
> five prior plans plus this one, `2026-07-22-newton-v2` itself — are
> frozen in place as a read-only historical record. New plans are
> written under `.newton/specs/` going forward; nothing is moved or
> renamed. An archived `.ai/specs` plan loses `plan:`/`task:` graph-
> entity indexing by `newton-knowledge` (it is indexed as a plain file
> only, and only if it matches the knowledge corpus's `include`/
> `exclude` globs) and can never be named in a `prerequisites:` list —
> see Decision 2 in `000-overview.md`.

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
  `.newton/specs/`, including per-plan lifecycle hooks and custom
  executors.
- `newton:plan` — fans out one writer subagent per task, verifies
  with a deterministic lint (`plugins/newton/scripts/lint-plan.ts`)
  plus per-task verifier agents, runs `before_plan`/`after_plan`
  hooks (global `config.json` entries first, then the plan's own —
  generating any guard-rail scripts the plan declares), and flips
  the plan to `ready`.
- `newton:work` — computes dispatch waves from the task DAG, runs
  executor subagents in parallel, isolates failures, commits per
  task, runs `before_work`/`after_work` hooks once around the whole
  run (regenerating any guard-rail script missing at entry from its
  `check:` line), and reports once at the end.
- **Cross-plan prerequisites** — a plan's `000-overview.md` can
  declare `prerequisites: [<exact .newton/specs folder name>, ...]`
  (a legacy `.ai/specs` plan can never be named here — see the
  archive note under Project Structure above).
  `plugins/newton/scripts/lib/prerequisites.ts`'s
  `checkPrerequisites()` is wired into `plugins/newton/scripts/lint-plan.ts`, which
  runs in both `newton:plan`'s deterministic-lint step and
  `newton:work`'s entry gate, refusing loudly if a named
  prerequisite plan isn't `status: done` yet and naming the blocking
  plan and its current status in the lint output. An unmet
  prerequisite blocks a plan from ever reaching `ready`, not just
  from being delivered. Only `newton:brainstorm` is exempt, since it
  never invokes `plugins/newton/scripts/lint-plan.ts`.

Newton never writes implementation code; dispatched executors do.
Project-level settings live in `.newton/config.json` at the
consuming project's root (size budgets, rewrite attempts,
commit-per-task, context-monitor threshold, hook tiers, and
knowledge-corpus glob control).

No `.newton/config.json` file is required —
`plugins/newton/scripts/lib/config.ts`'s `loadConfig()` catches
`ENOENT` on that path and falls back to `defaultConfig()`, so an
absent file is a supported, fully-defaulted state rather than an
error. Unknown keys are rejected loudly as a `ConfigError`. The
example below is exactly that default, spelled out as a real
`.newton/config.json` you can drop in and edit selectively —
`mergeConfig()` only overrides the keys you set and keeps the rest
at these defaults:

```json
{
  "plan": {
    "task_size": { "warn_kb": 16, "fail_kb": 32 },
    "rewrite_attempts": 2
  },
  "work": { "commit_per_task": true },
  "context_monitor": { "warn_at": 0.5 },
  "hooks": {
    "before_plan": [],
    "after_plan": [],
    "before_work": [],
    "after_work": []
  },
  "knowledge": {
    "include": ["**/*"],
    "exclude": [
      "node_modules/**",
      ".git/**",
      ".newton/tmp/**",
      ".newton/db/**",
      "dist/**",
      "build/**"
    ],
    "chunk_lines": 60,
    "chunk_overlap": 10,
    "default_top_k": 8,
    "auto_recall": "phase"
  }
}
```

Newton runs hooks at exactly four phase-level points —
`before_plan`, `after_plan`, `before_work`, `after_work` — merged
from two tiers: global hooks declared in `config.json`'s `hooks:`
section run for every plan; per-plan hooks declared in a plan's
`000-overview.md` frontmatter run after the global ones, in order.
A `before_*` hook's stdout is captured and injected into that
phase's context, and a non-zero exit aborts the phase, naming the
hook and its tier; an `after_*` hook's non-zero exit is reported in
the phase summary but never rolled back. Newton itself also
generates a second, temporary kind of hook entry — a `script:`
entry pointing into `.newton/tmp/scripts/<plan-slug>/` and carrying
a `check:` sentence describing what it must verify — to gate each
phase with plan-specific guard rails; `newton:work`'s entry gate
regenerates any guard-rail script missing from a fresh clone
straight from its `check:` line, and the whole
`.newton/tmp/scripts/<plan-slug>/` directory is deleted once the
plan reaches `status: done`. `knowledge.auto_recall` (`"phase"` by
default, or the opt-in `"prompt"`, or `"off"`) controls when
relevant indexed chunks get recalled into context automatically —
see Knowledge retrieval below.

## Quickstart Walkthrough

A worked example, start to finish. Suppose you want to add a
`/healthz` endpoint that checks database connectivity to a
hypothetical service in this repo. The three slash-command lines
below are typed into an active `claude` session, not run in a shell.

**1. Brainstorm**

```
/newton:brainstorm add a /healthz endpoint that checks DB connectivity
```

Newton reads `.newton/config.json` if present, scans
`.newton/specs/` for related prior plans, and interviews you one
question at a time, each with a recommended answer:

```
Claude: Should /healthz check only the DB, or also downstream
services (cache, queue)? Recommended: DB only — narrowest scope;
add downstream checks in a follow-up plan if paging needs it.
You: DB only.
```

After a few rounds covering lifecycle hooks, custom executors, and
prerequisite plans, Claude presents the design in sections you
approve one at a time, then writes:

```
.newton/specs/2026-07-21-healthz-endpoint/000-overview.md
```

with `status: draft`. On your explicit approval of the written file,
it flips to `status: approved` via `plugins/newton/scripts/plan-status.ts` and tells you the
plan is ready for `newton:plan`.

**2. Plan**

```
/newton:plan .newton/specs/2026-07-21-healthz-endpoint
```

Newton derives one skeleton per task from the overview's dependency
table, runs `before_plan` hooks (global `config.json` entries, then
the plan's own — generating any guard-rail scripts it declares),
then fans out one writer subagent per task — always, no threshold —
producing files such as:

```
.newton/specs/2026-07-21-healthz-endpoint/001-db-ping-util.md
.newton/specs/2026-07-21-healthz-endpoint/002-healthz-route.md
.newton/specs/2026-07-21-healthz-endpoint/003-integration-test.md
```

It runs `plugins/newton/scripts/lint-plan.ts` against the whole plan directory,
dispatches one verifier subagent per task file, and rewrites (up to
`plan.rewrite_attempts` from `.newton/config.json`, default 2) any
task that fails lint or verification. Once every task is clean, it
runs `after_plan` hooks and flips the overview to `status: ready`,
reporting the task table — number, slug, requires, wave.

**3. Work**

```
/newton:work .newton/specs/2026-07-21-healthz-endpoint
```

Newton re-lints the plan, checks the working tree is clean, flips the
overview to `in_progress`, then repeatedly asks
`plugins/newton/scripts/plan-waves.ts --next` for the next dispatchable task
numbers. Tasks in the same wave with no dependency between them run
in parallel; each dispatches one executor subagent — there is no
per-task hook point anymore. `before_work`/`after_work` hooks
(global then plan) run once around the whole wave sequence instead,
with the entry gate regenerating any guard-rail script missing from
its `check:` line before the first wave dispatches. A task that
fails is marked `failed`, its dependents cascade to `blocked`, and
every unrelated branch keeps running. Each task that finishes clean
gets its own commit — one task, one commit, never batched. Once
every task is `done`, the overview flips to `done` and Newton
produces one consolidated report at the end, not a drip-feed during
the run.

## Knowledge retrieval (newton-knowledge)

Newton ships an MCP server, `newton-knowledge`, indexing this repo's
code, docs, and `.newton/specs` plans into hybrid full-text +
knowledge-graph search (`search`, `get_entity`, `traverse`,
`reindex`, `status`). Claude Code sessions with the Newton plugin
installed get it automatically via `plugins/newton/.mcp.json`.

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

Works with or without the rest of Newton: a repo with no
`.newton/specs` plans still gets full BM25 search over indexed
files, just no `plan:`/`task:` graph nodes.

### How indexing works

The MCP server persists everything in one SQLite database via
Node's built-in `node:sqlite` module (`DatabaseSync`), opened once
per server process. Four tables back the hybrid search:

- `files` — one row per indexed path (`path`, `mtime_ms`, a SHA-256
  `hash` of its content, `kind` of `spec` or `source`), used to
  detect changed and removed files without re-reading everything on
  every reindex.
- `chunks` — an FTS5 virtual table (`entity_id`, `path`,
  `start_line`, `end_line`, `content`) holding the full-text index.
  `search` queries it with FTS5's `MATCH` operator, ranks hits with
  `bm25(chunks)`, and returns a `snippet()`-highlighted excerpt
  around the match — this is the BM25 half of "hybrid".
- `entities` — the graph nodes: `file:<path>` for every indexed
  source file, `plan:<slug>` for each `.newton/specs` plan
  overview, and `task:<slug>:<n>` for each task file inside that
  plan.
- `relations` — the graph edges between those entities: `has_task`
  (plan → its tasks), `requires` (task → the tasks it depends on,
  read from frontmatter), and `touches` (task → the files listed in
  its `files:` frontmatter). `traverse` walks these breadth-first
  from a starting entity id, up to 5 hops, optionally filtered to
  one relation kind — this is the graph half of "hybrid".

What gets indexed is driven by `.newton/config.json`'s `knowledge`
block: `include`/`exclude` glob arrays matched with Node ≥ 24's
zero-dependency `path.matchesGlob`, defaulting to
`include: ["**/*"]` and `exclude: ["node_modules/**", ".git/**",
".newton/tmp/**", ".newton/db/**", "dist/**", "build/**"]` — every
file matching `include` and not matching `exclude`, skipping
binaries and anything over 1 MB, chunked into `chunk_lines`-line
windows (default 60) with `chunk_overlap` lines of overlap between
consecutive chunks (default 10), each tied to a `file:` entity.
`.newton/specs/<plan-dir>/*.md` plan directories are exempt from
`include`/`exclude` for graph-entity parsing: the directory is
always parsed as a Newton plan, producing one `plan:` entity for
the overview and one `task:` entity per task file — each still
chunked into `chunks` for full-text hits — with
`has_task`/`requires`/`touches` relations wired from the parsed
frontmatter, so an exclude such as `**/*.md` narrows chunk indexing
without ever silencing the plan/task graph.

### Data locality and reindexing

Everything the server builds lives in one file,
`.newton/db/knowledge.sqlite` relative to the project root —
created automatically, along with the `.newton/db/` directory, the
first time the server opens it; `.newton/db/` and `.newton/tmp/`
are gitignored, while `.newton/specs/` and `.newton/config.json`
are tracked. Nothing indexed by `newton-knowledge` (file contents,
plan/task text, entity and relation data) leaves the machine: the
server only speaks MCP over stdio to whichever client launched it,
and none of `plugins/newton/scripts/lib/store.ts`,
`plugins/newton/scripts/lib/indexer.ts`,
`plugins/newton/scripts/lib/search.ts`, or
`plugins/newton/scripts/lib/graph.ts` makes an outbound network
call.

Reindexing is incremental and now partly automatic. A `SessionStart`
hook runs `plugins/newton/scripts/session-start.ts`, which performs
an incremental reindex and prints a short digest at the start of
every Claude Code session — it never blocks the session: reindex
errors are reported in the digest and swallowed. `before_plan`/
`before_work` hooks call `plugins/newton/scripts/recall.ts` to
inject relevant indexed chunks into that phase's context, and
`after_plan`/`after_work` hooks reindex changed files once the
phase finishes. This automatic recall is controlled by
`knowledge.auto_recall` in `.newton/config.json`: `"phase"` (the
default) recalls at those phase boundaries only, `"prompt"` is an
opt-in escape hatch for per-prompt recall (not defaulted to — token
cost and snippet noise are real), and `"off"` disables automatic
recall entirely, leaving only the manual `search` tool. Outside
those automatic points, a client can still call `reindex` manually
at any time; it compares each candidate file's mtime — and, on an
mtime change, a SHA-256 content hash — against what's stored, so
unchanged files are skipped rather than re-chunked. Call `status`
first to check for drift: it re-stats every indexed path against
the working tree and reports `stale: true` if any path's mtime
differs or the file is gone, alongside `lastIndexedAt`, a
per-entity-kind breakdown, and a total chunk count.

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
