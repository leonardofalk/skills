---
task: 10
slug: docs-and-rules
requires: [4, 5, 6, 8]
status: done
files:
  - README.md
---

# Task Ten — Docs and Rules

Read `000-overview.md` first.

## Interfaces

This task edits prose only — no code, no scripts, no tests. It
consumes the ground truth already fixed in `000-overview.md`:
Decisions 1–12, the `.newton/config.json` full-defaults JSON block,
the "Repository Layout (after this plan)" tree, and the Migration &
Compatibility section. It produces no interface for other tasks;
task 11 (e2e-verification) consumes this task's *result* — the
edited `README.md` — only to run its own `grep`/read-through accuracy
sweep, not any code symbol.

**README.md sections changed, one line each:**

| Heading                                     | Change                                                                                                                                                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `## Project Structure`                       | Tree rewritten for `.newton/{specs,config.json,tmp,db}`; `.ai/specs/` shrinks to a one-line legacy-archive pointer; new callout note added directly below the tree.                                          |
| `## Installing Newton`                       | Bullets repoint `.ai/specs/` → `.newton/specs/`; hook mentions repoint to the four-point vocabulary; the `newton.yml`/YAML example is replaced by the full `.newton/config.json` JSON defaults block plus a new paragraph on hook tiers and guard rails. |
| `## Quickstart Walkthrough`                  | Every `.ai/specs/...` path, `newton.yml` mention, and `before_write`/`after_write`/`before_task`/`after_task` reference updated to `.newton/specs/...`, `.newton/config.json`, and `before_plan`/`after_plan`/`before_work`/`after_work`. |
| `## Knowledge retrieval (newton-knowledge)`  | Full rewrite: `.ai/specs` → `.newton/specs` throughout; corpus control paragraph replaced (`roots`/`exclude_dirs` → `include`/`exclude` globs, plan-graph exemption); DB path `.newton/knowledge.db` → `.newton/db/knowledge.sqlite`; new paragraph on `SessionStart` reindex+digest, phase-boundary recall, and `knowledge.auto_recall`. |

**Sections reviewed, left unchanged (no old-layout terms present in
either, so no step below rewrites them):** `## Requirements` (its
`.ai/specs/2026-07-19-...` and `.ai/specs/2026-07-20-...` example
paths are historical citations to already-archived plans and stay
accurate under the Migration & Compatibility section — Decision 2
archives those directories in place, it does not delete or rename
them); `## One-time setup`; `## Adding this marketplace to Claude
Code`; `## Adding a future plugin`; `## Validation`; `## Testing`.

**Exact replacement text for `~/.claude/rules/06-plans.md`** (manual
step, spelled out fully in Step 5 below — reproduced here per the
Interfaces convention since it is the one non-README artifact this
task's body must specify precisely):

```
Replace:

    All implementation plans, feature specs, and architectural decisions must live under `.ai/specs/`:

    PATTERN: `.ai/specs/YYYY-MM-DD-{feature-slug}/{NNN}-{file-slug}.md`

With:

    All implementation plans, feature specs, and architectural decisions must
    live under a project-local specs directory. Detect which one applies to
    the current project, in this order:

    - **Newton-equipped project** — a `.newton/` directory or a
      `plugins/newton/` plugin directory exists at the project root. Use:

      PATTERN: `.newton/specs/YYYY-MM-DD-{feature-slug}/{NNN}-{file-slug}.md`

    - **All other projects** — neither a `.newton/` directory nor a
      `plugins/newton/` plugin directory exists. Use the unchanged pattern:

      PATTERN: `.ai/specs/YYYY-MM-DD-{feature-slug}/{NNN}-{file-slug}.md`

Everything below the PATTERN line (the `YYYY-MM-DD`/`{feature-slug}`/
`{NNN}`/`{file-slug}` bullet definitions, "If plans are made elsewhere,
move them to the correct folder and adapt names.", the Example layout,
the "(CRITICAL) Interview me relentlessly..." bullet, the 3-golden-rules
bullet, the mermaid bullet, the `000-init.md` bullet, the task-size-budget
bullet, the one-task-per-file bullet, the parallel-dispatch bullet, and
"Specs are committed to git...") stays exactly as written — none of it
is specs-root-specific. Only the Example layout's leading path prefix
(`.ai/specs/2026-06-10-initial-setup/`) is illustrative: for a
Newton-equipped project it is `.newton/specs/2026-06-10-initial-setup/`
instead, same three files inside.
```

## Steps

- [ ] **Step 1: Rewrite `## Project Structure` and add the legacy-archive note**

  Replace the entire `## Project Structure` section (the heading, the
  fenced tree, through the blank line before `## One-time setup`) with:

  `````markdown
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
  `````

  Verification:

  ```bash
  grep -n "knowledge.db (newton-knowledge" README.md
  ```

  Expected: no output — the old runtime-only `.newton/` bullet and its
  `knowledge.db` mention are gone from the Project Structure tree.

  ```bash
  grep -n "knowledge.sqlite" README.md
  ```

  Expected: at least one match, inside the new `.newton/` tree branch
  (the tree renders `db/` and `knowledge.sqlite` on separate lines, so
  the contiguous string `db/knowledge.sqlite` does not match here —
  that check belongs to Step 4's prose, not this tree).

  ```bash
  grep -n "Legacy plan archive" README.md
  ```

  Expected: exactly one match — the new callout paragraph.

- [ ] **Step 2: Rewrite `## Installing Newton`**

  Replace the entire `## Installing Newton` section (heading through
  the closing ` ``` ` of the config example, up to the blank line
  before `## Quickstart Walkthrough`) with:

  `````markdown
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
  `````

  Verification:

  ```bash
  grep -n "newton.yml" README.md
  ```

  Expected: no output — every `newton.yml` mention in this section is
  gone.

  ```bash
  grep -n "before_task\|after_task" README.md
  ```

  Expected: no output from this section (Step 3 removes the remaining
  occurrence in Quickstart Walkthrough; if run only after Step 2, the
  Quickstart occurrence still shows — re-run after Step 3 for a fully
  clean result).

  ```bash
  grep -n '"auto_recall": "phase"' README.md
  ```

  Expected: exactly one match, inside the new JSON config block.

- [ ] **Step 3: Rewrite `## Quickstart Walkthrough`**

  Replace the entire `## Quickstart Walkthrough` section (heading
  through the paragraph ending "...not a drip-feed during the run.",
  up to the blank line before `## Knowledge retrieval
  (newton-knowledge)`) with:

  `````markdown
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
  `````

  Verification:

  ```bash
  grep -n "\.ai/specs/2026-07-21-healthz-endpoint" README.md
  ```

  Expected: no output — every Quickstart path now reads
  `.newton/specs/2026-07-21-healthz-endpoint`.

  ```bash
  grep -n "before_task\|after_task\|before_write\|after_write" README.md
  ```

  Expected: no output anywhere in the file — this is the last section
  carrying the old hook-point names.

  ```bash
  grep -c "\.newton/specs/2026-07-21-healthz-endpoint" README.md
  ```

  Expected: `6` — one in the brainstorm output path, one in the
  `/newton:plan` command, three task-file paths, and one in the
  `/newton:work` command.

- [ ] **Step 4: Rewrite `## Knowledge retrieval (newton-knowledge)`**

  Replace the entire `## Knowledge retrieval (newton-knowledge)`
  section (heading through the paragraph ending "...a total chunk
  count.", up to the blank line before `## Adding a future plugin`)
  with:

  `````markdown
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
  `````

  Verification:

  ```bash
  grep -n "newton\.yml\|roots\|exclude_dirs\|knowledge\.db'" README.md
  ```

  Expected: no output — every legacy config-format and corpus-control
  term from this section is gone from the whole file. (`.ai/specs` is
  checked separately below, not here — it deliberately survives in
  two places by design: the `## Requirements` section's historical
  citations and Step 1's "Legacy plan archive" callout, so a
  whole-file zero-match check on it would be wrong.)

  ```bash
  grep -n "auto_recall\|SessionStart\|session-start.ts\|recall.ts" README.md
  ```

  Expected: at least one match each, all inside the rewritten
  Knowledge retrieval section (plus the one `auto_recall` mention
  already added in Step 2's Installing Newton paragraph).

  ```bash
  grep -n "db/knowledge.sqlite" README.md
  ```

  Expected: exactly one match, inside Data locality and reindexing
  (this step). The Project Structure tree from Step 1 renders `db/`
  and `knowledge.sqlite` on separate lines, so it does not contribute
  a contiguous match here — Step 1's own verification checks
  `knowledge.sqlite` alone for that reason.

- [ ] **Step 5: Manual step for the user, not part of this commit**

  This step edits nothing in this repository. `~/.claude/rules/`
  lives outside `ai-marketplace` — the overview's Migration &
  Compatibility section states plainly that this global rule "is
  rewritten by hand (it lives outside this repo and cannot be
  committed here)". Present the following to the user as something
  they must apply themselves to
  `~/.claude/rules/06-plans.md`:

  > **Manual step — apply this yourself to `~/.claude/rules/06-plans.md`
  > (outside this repo, not committed by Newton):**
  >
  > Replace:
  >
  > ```
  > All implementation plans, feature specs, and architectural decisions must live under `.ai/specs/`:
  >
  > PATTERN: `.ai/specs/YYYY-MM-DD-{feature-slug}/{NNN}-{file-slug}.md`
  > ```
  >
  > With:
  >
  > ```
  > All implementation plans, feature specs, and architectural decisions must
  > live under a project-local specs directory. Detect which one applies to
  > the current project, in this order:
  >
  > - **Newton-equipped project** — a `.newton/` directory or a
  >   `plugins/newton/` plugin directory exists at the project root. Use:
  >
  >   PATTERN: `.newton/specs/YYYY-MM-DD-{feature-slug}/{NNN}-{file-slug}.md`
  >
  > - **All other projects** — neither a `.newton/` directory nor a
  >   `plugins/newton/` plugin directory exists. Use the unchanged pattern:
  >
  >   PATTERN: `.ai/specs/YYYY-MM-DD-{feature-slug}/{NNN}-{file-slug}.md`
  > ```
  >
  > Leave everything below the PATTERN line untouched (the
  > `YYYY-MM-DD`/`{feature-slug}`/`{NNN}`/`{file-slug}` bullet
  > definitions, "If plans are made elsewhere, move them to the correct
  > folder and adapt names.", the Example layout, the "(CRITICAL)
  > Interview me relentlessly..." bullet, the 3-golden-rules bullet, the
  > mermaid bullet, the `000-init.md` bullet, the task-size-budget
  > bullet, the one-task-per-file bullet, the parallel-dispatch bullet,
  > and "Specs are committed to git..."). None of it is specs-root-
  > specific — only the Example layout's leading path prefix
  > (`.ai/specs/2026-06-10-initial-setup/`) is illustrative: for a
  > Newton-equipped project it becomes
  > `.newton/specs/2026-06-10-initial-setup/` instead, same three files
  > inside.

  Verification: this step has no `grep`/file check inside
  `ai-marketplace`, because the target file is not in this repository
  — the check is that the user has been shown the exact block above
  and applies it to their own `~/.claude/rules/06-plans.md` at their
  convenience.

- [ ] **Step 6: Commit.**

  Step 5 is a manual instruction shown to the user, not a repo file —
  only `README.md` (Steps 1–4) belongs in this task's commit.

  ```bash
  git add README.md
  git commit -m "docs: repoint README to .newton/ layout and hook vocabulary"
  ```
