---
plan: newton-knowledge-server
created: 2026-07-20
status: approved
tasks: 12
prerequisites:
  - 2026-07-19-newton-planning-core
---

# Newton Knowledge Server — Design

**Status:** Approved (pending final spec review)
**Date:** 2026-07-20
**Author:** Leonardo (design captured by Claude via superpowers:brainstorming)
**Sub-project:** C of 4 (A: planning core — spec complete, code not yet
built; B: RFC/ADR generation; D: visual UI — each its own cycle)

## Goal

Ship an MCP server, `newton-knowledge`, living inside the Newton
plugin, that indexes this repository's code, docs, and `.ai/specs`
plans into a hybrid full-text + knowledge-graph store, and exposes
that as MCP tools. **Its consumer is any LLM-based coding agent that
speaks MCP** — Claude Code, Codex, or anything else — not just Newton.
MCP servers are consumer-agnostic by construction: `newton-knowledge`
is a standalone stdio JSON-RPC process, reachable by any MCP client
that points its own config at `plugins/newton/scripts/mcp-server.ts`,
with or without the rest of Newton installed. Newton's own
`newton:brainstorm` (research phase) and `newton:plan` (writer/
verifier grounding) are simply the *first* integration, wired up
because they already exist and stand to gain the most immediately —
not the boundary of who this serves. This closes sub-project A's
Non-Goal C: "Knowledge graph / RAG server... C will be designed as an
MCP server inside the Newton plugin."

## Non-Goals

- **Embeddings / vector search.** No external embeddings API, no
  vector store. Retrieval is BM25 full-text plus structural graph
  traversal only. Flagged as a future extension point, not built here.
- **claude-mem integration.** The claude-mem plugin's observation
  database is a separate trust boundary and schema that can change
  under us; not indexed.
- **Global `~/.claude` indexing.** Rules and installed skills outside
  this project are out of scope; the server's corpus boundary is the
  project root.
- **NLP-based entity/relation extraction.** Graph entities and
  relations come only from what frontmatter and directory structure
  already state explicitly (see Decision 6). No prose parsing to infer
  new relationships.
- **A filesystem watcher / live reindexing.** Reindex is triggered
  on demand (CLI or MCP tool), never automatic on file change.
- **Multi-project or hosted scenarios.** One project root per server
  process, matching Newton's existing personal-local-only scope.
- **Newton writing implementation code itself, ever** (unchanged from
  sub-project A).

## Prerequisites

This plan reuses sub-project A's library contracts rather than
re-deriving them: `scripts/lib/yaml-lite.ts` and `frontmatter.ts` (A
task 1), `scripts/lib/types.ts` and `plan.ts` (A task 2), and
`scripts/lib/config.ts` (A task 4). **Before task C-1 of this plan
begins, A's tasks 1, 2, and 4 must be implemented and merged.** If
they are not yet merged when execution starts, run those three tasks
from `newton-planning-core` first — do not reimplement their contracts
here (see Decision 7 for why this isn't encoded in the task DAG
itself).

**Verified, not assumed (2026-07-20):** while this plan was being
written, sub-project A's implementation was actually in progress in
this repository. `config.ts`, `plan.ts`, `frontmatter.ts`, and
`types.ts` were read directly off disk and are byte-identical to the
contracts A's own task specs (001/002/004) describe — the interfaces
this plan's tasks import (`loadConfig`, `defaultConfig`, `mergeConfig`,
`loadPlanDir`, `parseOverviewFrontmatter`, `parseTaskFrontmatter`,
`extractFrontmatter`, `PlanValidationError`) are exactly as assumed
throughout tasks 1, 5, and 9. A's own task 11 (manifests-cleanup) had
also already run, which is why this plan's task 11 edits `plugin.json`
and `marketplace.json` in place against their real current content
instead of a hypothetical starting point.

**Machine-enforced as of 2026-07-20:** this dependency is now also a
real `prerequisites:` frontmatter entry (see this file's frontmatter
above), checked by `lint-plan.ts` — the plan
`newton-cross-plan-prerequisites` implements the gate this paragraph
used to only describe in prose.

## Decisions

| # | Question | Decision | Why |
| - | -------- | -------- | --- |
| 1 | Retrieval engine | Hybrid: `node:sqlite` FTS5 (BM25) full-text + relational knowledge-graph tables, both in one SQLite file | Zero npm deps (verified: Node v24.10.0 runs FTS5 virtual tables with no flags); offline; deterministic. Embeddings need an external API and would break the plugin's no-npm-install-at-runtime constraint |
| 2 | Consumers | Any MCP-capable AI coding agent (Claude Code, Codex, etc.); Newton's `newton:brainstorm`/`newton:plan` are the first integration, not the scope boundary | The server is a standalone stdio process — nothing about it is Newton-exclusive. Corrected mid-plan: the original framing narrowed this to Newton's own skills, which undersold what "MCP server for augmented retrieval" already gives for free |
| 3 | Corpus | Whole repo tree (code + docs) plus `.ai/specs/**` plans, parsed structurally | User-selected. claude-mem and global `~/.claude` are explicitly excluded (Non-Goals) — different trust boundaries and lifetimes |
| 4 | MCP transport | Hand-rolled newline-delimited JSON-RPC 2.0 over stdio — no `@modelcontextprotocol/sdk` | Sub-project A's zero-runtime-dependency constraint applies to the whole plugin (plugins are copied on install, no `npm install` step). The subset needed — `initialize`, `tools/list`, `tools/call` — is small and fully unit-testable in-process |
| 5 | MCP capability surface | Tools only. No resources, no prompts capabilities | YAGNI — every consumer identified so far (Newton's skills, a Codex/Claude session doing ad hoc retrieval) needs query and traversal, not a resource browser |
| 6 | Graph entities & relations (v1) | Three entity kinds: `file`, `plan`, `task`. Three relation kinds: `has_task`, `requires`, `touches` | These are exactly what frontmatter and directory layout already state. A plan's Decisions table (prose) stays full-text searchable but is not promoted to graph nodes in v1 — that needs markdown-table parsing, deferred as a follow-up |
| 7 | Cross-plan dependency on sub-project A | Documented as prose (this Prerequisites section), not encoded in task frontmatter `requires:` | Sub-project A's own schema defines `requires` as `number[]` scoped to task numbers *within one plan directory* (verified in `002-plan-model.md`). Extending it to cross-plan references would mean changing A's already-written, unimplemented-but-approved schema — out of scope for C |
| 8 | Chunking strategy | Fixed-line window (default 60 lines, 10-line overlap), language-agnostic | An AST- or heading-aware chunker is real complexity and, for code, a new dependency surface (a TS parser). Fixed-window chunking is deterministic, zero-dep, and sufficient for BM25 recall in a personal repo; revisit only if search quality proves inadequate |
| 9 | Excluding paths from indexing | `exclude_dirs`: a list of directory basenames skipped anywhere in the walk (not glob patterns) | A real glob engine is unwarranted complexity for "skip `node_modules`, `.git`, build output." Directory-basename exclusion covers the real cases with no new parsing surface |
| 10 | Staleness detection | Per-file `mtime_ms` fast-path, falling back to a `sha256` content hash when mtime looks stale | Skips rehashing unchanged files on every reindex while still catching content changes after operations that don't preserve mtime (e.g. some git checkouts) |
| 11 | Config location | Extend the existing `newton.yml` with a new `knowledge:` section, rather than a second config file | Sub-project A already fixed `newton.yml` as "settings only, never hooks," one file, one job. A second config file would fragment that without a new lifetime to justify it |
| 12 | Index storage location | `.newton/knowledge.db`, gitignored | It is a derived artifact rebuildable from source at any time via `reindex`, never a source of truth, and must never become a merge conflict |
| 13 | Reindex trigger | On demand only: `scripts/reindex.ts` CLI, or the MCP `reindex` tool (same underlying function) | Matches Newton's existing script-gated, synchronous philosophy (sub-project A, Decisions 5–6); a watcher is a persistent-process concern and a new failure surface not justified yet |
| 14 | Binary/oversized file handling | Skip files containing a NUL byte (binary) or larger than an internal 1 MB constant; not user-configurable | Keeps the `knowledge:` config surface tight (5 fields). A hardcoded, documented default is revisited only if it proves wrong in practice |

## Architecture

```mermaid
flowchart LR
    FS["Repo tree\ncode + docs + .ai/specs/**"] -->|walk, exclude_dirs| IDX[indexer.ts]
    PL["plan.ts / frontmatter.ts\n(sub-project A, reused)"] -.->|loadPlanDir| IDX
    IDX -->|chunks, 60 lines / 10 overlap| STORE[(knowledge.db\nFTS5 chunks)]
    IDX -->|entities + relations| STORE
    STORE --> SRCH[search.ts]
    STORE --> GRAPH[graph.ts]
    CFG["newton.yml\nknowledge: section"] -.-> IDX
    CFG -.-> SRV

    subgraph SRV["mcp-server.ts (stdio)"]
      PROTO[mcp-protocol.ts\nJSON-RPC dispatch] --> TOOLS[tools.ts]
    end
    SRCH --> TOOLS
    GRAPH --> TOOLS
    IDX --> TOOLS
    TOOLS -->|search · get_entity · traverse · reindex · status| CLIENT["newton:brainstorm\nnewton:plan\n(MCP tool calls)"]
```

Six library modules (`config` extension, `store`, `mcp-protocol`,
`validators`, `indexer`, `graph`, `search` — seven counting the config
extension) feed one CLI-driven server and one CLI-driven manual
reindexer. Every module is independently unit-testable; only the final
task spawns the real subprocess.

### Tool surface

| Tool | Purpose | Key inputs |
| ---- | ------- | ---------- |
| `search` | Hybrid BM25 full-text search across chunks | `query` (required), `top_k`, `kind` (`file`\|`plan`\|`task`) |
| `get_entity` | Fetch one entity by id | `id` (required) |
| `traverse` | Walk the graph from an entity via its relations | `entity_id` (required), `relation`, `depth` |
| `reindex` | Incrementally rebuild the index from disk | `paths` (optional subset) |
| `status` | Index health: last run, counts, staleness | — |

Entity ids: `file:<repo-relative-path>`, `plan:<plan-slug>`,
`task:<plan-slug>:<task-number>`. A `touches` relation whose target
file isn't itself indexed (e.g. a task's `files:` entry that doesn't
exist yet) still resolves — `get_entity` returns `found: false` for
that id rather than erroring, so `traverse` results stay honest about
what is and isn't real yet.

### Using it outside Claude Code / Newton

`plugins/newton/.mcp.json` (task 11) is how Claude Code auto-registers
the server *for sessions with the Newton plugin installed* — that is
a Claude Code plugin-loading mechanism, not a property of the server
itself. Any other MCP-capable tool (a Codex session, a different
Claude Code project without Newton, a custom agent harness) attaches
to the exact same process by pointing its own MCP config at the same
command, independent of Newton:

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

The server reads `newton.yml` and `.ai/specs/**` if present (richer
graph) but works with neither — a repo with no Newton plans at all
still gets full BM25 search over `file:` entities, just no `plan:`/
`task:` graph nodes. Task 11 adds a short README section spelling this
out, since "any AI tool that works as an LLM" is the actual target
audience, not a hypothetical extension.

## Plan Format & Schemas

### `newton.yml` — new `knowledge:` section

Extends sub-project A's `NewtonConfig` (task 4) with one more
top-level key, validated with the same strict, loud-error style
already established there (unknown keys are `ConfigError`s):

```yaml
knowledge:
  roots: ["."]                 # repo-relative; default ["."]
  exclude_dirs:                 # basenames skipped anywhere in the walk
    - node_modules
    - .git
    - .newton
    - dist
    - build
  chunk_lines: 60
  chunk_overlap: 10
  default_top_k: 8
```

### SQLite schema (`.newton/knowledge.db`)

```sql
CREATE TABLE IF NOT EXISTS files (
  path TEXT PRIMARY KEY,
  mtime_ms INTEGER NOT NULL,
  hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('spec', 'source'))
);

CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
  entity_id UNINDEXED,
  path UNINDEXED,
  start_line UNINDEXED,
  end_line UNINDEXED,
  content
);

CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('file', 'plan', 'task')),
  label TEXT NOT NULL,
  path TEXT
);

CREATE TABLE IF NOT EXISTS relations (
  src TEXT NOT NULL,
  relation TEXT NOT NULL CHECK (relation IN ('has_task', 'requires', 'touches')),
  dst TEXT NOT NULL,
  PRIMARY KEY (src, relation, dst)
);
```

### MCP tool JSON schemas (returned from `tools/list`)

```json
[
  {
    "name": "search",
    "description": "Hybrid full-text search (BM25) over indexed repo code, docs, and .ai/specs plans.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "query": { "type": "string", "minLength": 1 },
        "top_k": { "type": "integer", "minimum": 1, "maximum": 50 },
        "kind": { "type": "string", "enum": ["file", "plan", "task"] }
      },
      "required": ["query"]
    }
  },
  {
    "name": "get_entity",
    "description": "Fetch a single indexed entity (file, plan, or task) by id.",
    "inputSchema": {
      "type": "object",
      "properties": { "id": { "type": "string", "minLength": 1 } },
      "required": ["id"]
    }
  },
  {
    "name": "traverse",
    "description": "Walk the knowledge graph from an entity via its relations.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "entity_id": { "type": "string", "minLength": 1 },
        "relation": { "type": "string", "enum": ["has_task", "requires", "touches"] },
        "depth": { "type": "integer", "minimum": 1, "maximum": 5 }
      },
      "required": ["entity_id"]
    }
  },
  {
    "name": "reindex",
    "description": "Incrementally rebuild the knowledge index from the filesystem.",
    "inputSchema": {
      "type": "object",
      "properties": { "paths": { "type": "array", "items": { "type": "string" } } },
      "required": []
    }
  },
  {
    "name": "status",
    "description": "Report index health: last reindex time, entity/chunk counts, staleness.",
    "inputSchema": { "type": "object", "properties": {}, "required": [] }
  }
]
```

## Repository Layout (after this sub-project)

```
plugins/newton/
├── .mcp.json                       # NEW — registers newton-knowledge stdio server
├── scripts/
│   ├── lib/
│   │   ├── config.ts                # EXTENDED (sub-project A, task 4) — knowledge: section
│   │   ├── store.ts                 # NEW — node:sqlite schema, open/close, busy_timeout
│   │   ├── mcp-protocol.ts          # NEW — JSON-RPC 2.0 stdio framing + dispatch
│   │   ├── validators.ts            # NEW — per-tool input validation
│   │   ├── chunk.ts                 # NEW — fixed-line-window chunker
│   │   ├── indexer.ts               # NEW — walk + chunk + spec parse + upsert
│   │   ├── graph.ts                 # NEW — entity/relation reads + traversal
│   │   ├── search.ts                # NEW — FTS5 BM25 query wrapper
│   │   └── tools.ts                 # NEW — the 5 tool handlers
│   ├── mcp-server.ts                 # NEW — stdio server CLI entry
│   └── reindex.ts                    # NEW — manual reindex CLI entry
└── .newton/
    └── knowledge.db                  # generated, gitignored — derived index
```

`.gitignore` gains a `/plugins/newton/.newton/` entry. `plugin.json`
and `marketplace.json` descriptions gain a clause about retrieval
(task 11).

## Error Handling

- The indexer never aborts a whole reindex on one bad file: a spec
  directory that fails `loadPlanDir` validation falls back to indexing
  its markdown files as plain source (still searchable, just without
  graph entities), and the failure reason is collected in the
  `reindex`/CLI summary — never silently dropped.
- `store.ts` opens with `PRAGMA busy_timeout = 5000` so a manual
  `reindex.ts` run and a live server don't immediately collide;
  concurrent-writer correctness beyond that is explicitly out of scope
  (Non-Goals — personal, single-user tool).
- MCP protocol errors use standard JSON-RPC 2.0 codes (`-32700` parse,
  `-32600` invalid request, `-32601` method not found, `-32602`
  invalid params, `-32603` internal) with a message naming the
  offending field — never a raw stack trace.
- Tool input validation happens before any handler runs
  (`validators.ts`); invalid input is a JSON-RPC `-32602` error, never
  a partially-run query.
- `get_entity`/`traverse` on an id that isn't indexed return
  `{ found: false }` rather than throwing — a missing entity is
  expected, ordinary data, not a system error.
- The server writes nothing but JSON-RPC messages to stdout; it is
  launched with `node --no-warnings` specifically so `node:sqlite`'s
  experimental-feature notice (confirmed to go to stderr, not stdout)
  never risks being mistaken for protocol traffic by an MCP client.

## Testing Strategy

- **Unit** — `node:test` per module: chunker boundaries/overlap,
  `store.ts` schema creation and busy-timeout, `mcp-protocol.ts`
  message parsing/dispatch (fed `JsonRpcRequest` objects directly, no
  subprocess), `validators.ts` per-tool accept/reject cases,
  `graph.ts` traversal, `search.ts` ranking. TDD, ≥95% coverage.
- **Integration** — the indexer run against a fixture repo tree
  (valid spec dir, a spec dir with a deliberately broken frontmatter
  file, plain source files, a binary file, an oversized file, an
  excluded directory) verifying: correct entities/relations, the
  broken spec dir degrades to plain-text indexing without aborting,
  binary/oversized/excluded files are skipped, and a second reindex
  with no filesystem changes touches zero rows (mtime fast-path).
- **E2E** — `mcp-server.ts` spawned as a real child process; the test
  speaks newline-delimited JSON-RPC over its stdio exactly as a real
  MCP client would: `initialize` → `notifications/initialized` →
  `tools/list` (assert all 5 schemas) → `tools/call` for each tool
  against the fixture repo, asserting real results. This is the same
  substitution sub-project A made for its own E2E tier (`claude plugin
  eval` is early-access gated on this machine) — a deterministic
  subprocess protocol test in place of an eval case, plus the
  install/invocation checklist stays manual until eval exits early
  access.

## Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task.
> Task files `001`–`012` in this folder each carry Newton-format YAML
> frontmatter (dogfooding, matching sub-project A's own convention) and
> checkbox steps. **Before task 001, confirm sub-project A's tasks 1,
> 2, and 4 are implemented** (see Prerequisites) — this plan's task 1
> edits `config.ts` in place and several later tasks import
> `frontmatter.ts`/`plan.ts` directly.

**Goal:** Build the `newton-knowledge` MCP server — 1 config
extension, 7 library modules, 2 CLIs, 1 plugin manifest update —
inside `plugins/newton/`.

**Architecture:** Same zero-dependency TypeScript, Node ≥24
type-stripping approach as sub-project A (verified on this machine:
`.ts` files run directly, no flags). Pure-function libraries under
`scripts/lib/`, thin CLI entry points guarded by `import.meta.main`.

**Tech Stack:** TypeScript (erasable-syntax only), `node:test` +
`node:assert`, `node:sqlite` (`DatabaseSync`, verified working with
FTS5 on Node v24.10.0 with no experimental flag — the runtime warning
lands on stderr only), `node:crypto` (`sha256` hashing), Node ≥ 24.

### Global Constraints

- Zero runtime npm dependencies — including no `@modelcontextprotocol/
  sdk`; the JSON-RPC/MCP subset needed is hand-rolled (Decision 4).
- Relative imports use explicit `.ts` extensions.
- Immutability: library functions never mutate inputs; file and
  database writes happen only in CLI mains and `indexer.ts`'s upsert
  functions, which are the one deliberate exception (they must persist
  state) and are the most heavily tested code in the plan.
- Coverage gate: `make test` enforces ≥95% line and function coverage
  over `plugins/newton/scripts/**`, matching sub-project A.
- Every commit message: `<type>: <description>` (≤72 chars), body ends
  with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- `.mcp.json` invokes `node --no-warnings <path-to-mcp-server.ts>` —
  confirmed convention from an installed marketplace plugin
  (`thedotmack/claude-mem`'s `.mcp.json`), adapted to Newton's simpler
  direct-`.ts`-execution model (no bundling step needed).

### Task Dependency Order

| Task | Slug | Requires | Wave |
| ---- | ---- | -------- | ---- |
| 1 | knowledge-config | — | 1 |
| 2 | sqlite-store | — | 1 |
| 3 | mcp-protocol | — | 1 |
| 4 | tool-validators | — | 1 |
| 5 | indexer | 1, 2 | 2 |
| 6 | graph | 2 | 2 |
| 7 | search | 2 | 2 |
| 8 | reindex-cli | 1, 2, 5 | 3 |
| 9 | tools | 4, 5, 6, 7 | 3 |
| 10 | mcp-server | 3, 9 | 4 |
| 11 | manifests-cleanup | 10 | 5 |
| 12 | e2e-verification | 10, 11 | 6 |

### Plan-Time Deviations from Sub-Project A's Precedent

- **`exclude` became `exclude_dirs`.** The AskUserQuestion gate that
  authorized this plan described the corpus in terms of glob-like
  categories ("repo code + docs," ".ai/specs plans"); implementing
  that literally would need a glob engine. Directory-basename exclusion
  covers the real cases (`node_modules`, `.git`, build output) with no
  new parsing surface — recorded as Decision 9.
- **E2E tier substitution carried forward.** Same grounded reason as
  sub-project A: `claude plugin eval` is early-access gated on this
  machine.

## Follow-ups (outside this sub-project)

- **Promote Decisions-table rows to graph entities.** Requires
  markdown-table parsing; deferred per Decision 6.
- **Embeddings/vector layer** as an additive extension once a
  zero-dependency or already-adopted embeddings path exists for this
  machine (e.g. if Newton ever gains an approved external-API budget).
- **Cross-plan DAG references** in Newton's own task schema, if a
  second plan ever needs to block on a specific task in another plan
  by number rather than by prose prerequisite (Decision 7).
- **Sub-project B** — RFC/ADR generation; could consume `search`/
  `traverse` to cite prior decisions when rendering RFCs.
- **Sub-project D** — visual UI; a natural consumer of `graph.ts`'s
  traversal for graph debugging views.
