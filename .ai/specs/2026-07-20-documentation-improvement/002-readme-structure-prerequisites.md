---
task: 2
slug: readme-structure-prerequisites
requires: [1]
status: pending
model: sonnet
effort: medium
files:
  - README.md
---

# Task Second — README Structure and Prerequisites

Read `000-overview.md` first.

## Interfaces

**Consumes from Task 1 (`doc-links-script`):** Nothing functionally.
This task's edits do not call, import, or depend on
`plugins/newton/scripts/lib/doc-links.ts` or the
`check-doc-links.ts` CLI. The dependency is declarative, not
functional: this plan's `work.after_task` hook
(`script:plugins/newton/scripts/check-doc-links.ts`,
`continue_on_error: false`) runs after every task, including this
one, and it can only run — let alone pass — once Task 1 has produced
that script. `requires: 1` exists so `newton:work` schedules Task 1
into an earlier wave and the hook has something to execute against
when this task's README edits complete; it is a build-order
dependency on the verification gate, not a data or code dependency
on Task 1's output.

**Hands to Task 3 (`readme-feature-sync-newton-yml`):** The edited
`README.md` with two new sections inserted between the intro
paragraph and `## One-time setup`. After this task, `README.md`'s
heading order top to bottom is: `# ai-marketplace` (title), the
intro paragraph, `## Requirements` (new), `## Project Structure`
(new), `## One-time setup`, `## Adding this marketplace to Claude
Code`, `## Installing Newton`, `## Knowledge retrieval
(newton-knowledge)`, `## Adding a future plugin`, `## Validation`,
`## Testing`. Task 3 does not touch `## Requirements` or `##
Project Structure` — it extends the `## Installing Newton` section's
bullet list and the paragraph below it (`Project-level settings live
in an optional newton.yml...`) into a full inline example. Task 3
must treat the two sections this task adds as fixed context above
the section it is editing, not as something to reflow.

## Steps

- [ ] **Step 1: Insert the `## Requirements` section.**

  Find this exact text (the file's opening, lines 1–7):

  ```
  # ai-marketplace

  Leonardo's personal Claude Code plugin marketplace: a local-only git
  repository conforming to Claude Code's native
  `.claude-plugin/marketplace.json` schema.

  ## One-time setup
  ```

  Replace it with:

  ```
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

  ## One-time setup
  ```

- [ ] **Step 2: Insert the `## Project Structure` section.**

  Find this exact text (present after Step 1's edit):

  ```
  - **Claude Code.** This repository is a Claude Code plugin
    marketplace. The `claude` CLI's `plugin marketplace` and `plugin
    install` subcommands, used under One-time setup and Installing
    Newton below, are how it is consumed.

  ## One-time setup
  ```

  Replace it with:

  ```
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
  ```

  Note the doubled fence in the replacement text above: the
  directory map is itself a fenced code block nested inside the
  `## Project Structure` section, so the section reads as a bare
  fenced code block in the final `README.md` exactly as shown
  between the inner pair of triple backticks.

- [ ] **Step 3: Confirm heading order.**

  Open `README.md` and confirm the top-to-bottom heading sequence
  now reads: `# ai-marketplace`, `## Requirements`, `## Project
  Structure`, `## One-time setup`, `## Adding this marketplace to
  Claude Code`, `## Installing Newton`, `## Knowledge retrieval
  (newton-knowledge)`, `## Adding a future plugin`, `## Validation`,
  `## Testing`. No other section's text changes.

- [ ] **Step 4: Commit the changes.**

  Stage `README.md` only and commit with:

  ```
  docs: add project structure map and requirements section

  Surfaces the Node >= 24 / Claude Code prerequisites and a
  directory map ahead of the setup commands, so the README no
  longer opens cold with `make install`.

  Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
  ```
