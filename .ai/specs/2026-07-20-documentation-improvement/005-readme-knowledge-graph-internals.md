---
task: 5
slug: readme-knowledge-graph-internals
requires: [4]
status: pending
model: sonnet
effort: medium
files:
  - README.md
---

# Task Fifth — README Knowledge Graph Internals

Read `000-overview.md` first.

## Interfaces

**Consumes (from Task 4):** `README.md` after task 4 has inserted its
quickstart walkthrough. Task 4's scope (per `000-overview.md`'s "What
Each README Addition Covers") is a new, self-contained quickstart
section demonstrating `brainstorm → plan → work` — it does not modify
or relocate the existing "Knowledge retrieval (newton-knowledge)"
section. That section therefore reaches this task byte-identical to
its current on-disk content (verified directly against the real
`README.md` while writing this task), whatever heading position it
ends up at after task 4's insertion. The quotes below anchor to that
verified content, not to a guess about task 4's output.

For grounding, the section this task extends currently reads exactly:

````markdown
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
````

**Hands off (to Task 6):** the fully-edited `README.md` — now carrying
tasks 2–5's additions (structure/prerequisites, feature sync +
`newton.yml` example, quickstart walkthrough, and this task's expanded
Knowledge retrieval section) — for task 6's deterministic
`check-doc-links.ts` pass and its fresh-read accuracy-review subagent.

## Steps

- [ ] **Step 1: Append a "How indexing works" subsection to the end of
  the Knowledge retrieval section.**

  Before (exact current text, immediately preceding the next heading):

  ```markdown
  Works with or without the rest of Newton: a repo with no `.ai/specs`
  plans still gets full BM25 search over indexed files, just no
  `plan:`/`task:` graph nodes.

  ## Adding a future plugin
  ```

  After (replace with this — inserts a new `###` subsection between
  the existing paragraph and the next `##` heading, changing nothing
  else on either side):

  ```markdown
  Works with or without the rest of Newton: a repo with no `.ai/specs`
  plans still gets full BM25 search over indexed files, just no
  `plan:`/`task:` graph nodes.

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
    source file, `plan:<slug>` for each `.ai/specs` plan overview, and
    `task:<slug>:<n>` for each task file inside that plan.
  - `relations` — the graph edges between those entities: `has_task`
    (plan → its tasks), `requires` (task → the tasks it depends on,
    read from frontmatter), and `touches` (task → the files listed in
    its `files:` frontmatter). `traverse` walks these breadth-first
    from a starting entity id, up to 5 hops, optionally filtered to
    one relation kind — this is the graph half of "hybrid".

  What gets indexed is driven by `newton.yml`'s `knowledge` block
  (`roots: ['.']`, `exclude_dirs: [node_modules, .git, .newton, dist,
  build]` by default): every file under `roots` outside an excluded
  directory, skipping binaries and anything over 1 MB, chunked into
  `chunk_lines`-line windows (default 60) with `chunk_overlap` lines of
  overlap between consecutive chunks (default 10), each tied to a
  `file:` entity. Anything under `.ai/specs/<plan-dir>/*.md` is handled
  differently: the directory is parsed as a Newton plan rather than
  indexed line-by-line, producing one `plan:` entity for the overview
  and one `task:` entity per task file — each still chunked into
  `chunks` for full-text hits — with `has_task`/`requires`/`touches`
  relations wired from the parsed frontmatter.

  ## Adding a future plugin
  ```

- [ ] **Step 2: Append a "Data locality and reindexing" subsection
  directly after the subsection added in Step 1.**

  Before (the tail end of Step 1's inserted text, immediately
  preceding the next heading):

  ```markdown
  differently: the directory is parsed as a Newton plan rather than
  indexed line-by-line, producing one `plan:` entity for the overview
  and one `task:` entity per task file — each still chunked into
  `chunks` for full-text hits — with `has_task`/`requires`/`touches`
  relations wired from the parsed frontmatter.

  ## Adding a future plugin
  ```

  After (replace with this — inserts a second new `###` subsection
  before the same `##` heading):

  ```markdown
  differently: the directory is parsed as a Newton plan rather than
  indexed line-by-line, producing one `plan:` entity for the overview
  and one `task:` entity per task file — each still chunked into
  `chunks` for full-text hits — with `has_task`/`requires`/`touches`
  relations wired from the parsed frontmatter.

  ### Data locality and reindexing

  Everything the server builds lives in one file, `.newton/knowledge.db`
  relative to the project root — created automatically, along with the
  `.newton/` directory, the first time the server opens it. Nothing
  indexed by `newton-knowledge` (file contents, plan/task text, entity
  and relation data) leaves the machine: the server only speaks MCP
  over stdio to whichever client launched it, and none of `store.ts`,
  `indexer.ts`, `search.ts`, or `graph.ts` makes an outbound network
  call.

  Reindexing is incremental but **not automatic**. Starting the server
  does not scan the filesystem; the index only updates when a client
  calls the `reindex` tool, which then compares each candidate file's
  mtime — and, on an mtime change, a SHA-256 content hash — against
  what's stored, so unchanged files are skipped rather than
  re-chunked. Until `reindex` is called, the index can silently drift
  out of sync with the working tree, including after `newton:work`
  edits a plan's task files. Call `status` first to check: it re-stats
  every indexed path against the working tree and reports `stale:
  true` if any path's mtime differs or the file is gone, alongside
  `lastIndexedAt`, a per-entity-kind breakdown, and a total chunk
  count.

  ## Adding a future plugin
  ```

- [ ] **Step 3: Commit.**

  Stage `README.md` and commit with:

  ```
  docs: document newton-knowledge indexing internals and data locality

  Extends the Knowledge retrieval section with how the SQLite +
  FTS5 hybrid search and graph actually work, what triggers a
  reindex, and that everything stays in .newton/knowledge.db with
  nothing leaving the machine.

  Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
  ```
