---
task: 11
slug: manifests-cleanup
requires: [10]
status: pending
model: sonnet
effort: low
files:
  - plugins/newton/.mcp.json
  - plugins/newton/.claude-plugin/plugin.json
  - .claude-plugin/marketplace.json
  - .gitignore
  - README.md
---

# Task Eleven — plugin manifests and gitignore

Read `000-overview.md` first (Repository Layout, `.mcp.json`
convention). Requires Task 10 (`mcp-server.ts` must exist so
`.mcp.json` points at something real).

**Cross-plan note, not hypothetical — verified on 2026-07-20 while
writing this plan:** sub-project A (`newton-planning-core`) has its
own task 11, also named `manifests-cleanup`, and it had already run by
the time this task was written: `plugin.json` was `0.2.0` with
description *"Planning framework: interview → fan-out plan writing →
verification → delivery orchestration. Newton never writes
implementation code; dispatched executors do."*, and
`marketplace.json`'s `newton` entry matched it exactly. **This task
edits those fields in place — append to the description, bump the
minor version from whatever is currently there — it never blindly
replaces the whole file with a hardcoded blob.** That keeps this task
correct regardless of which plan's manifest task actually ran first on
a given machine.

- [ ] **Step 1: Create `plugins/newton/.mcp.json`**

```json
{
  "mcpServers": {
    "newton-knowledge": {
      "type": "stdio",
      "command": "node",
      "args": ["--no-warnings", "${CLAUDE_PLUGIN_ROOT}/scripts/mcp-server.ts"]
    }
  }
}
```

`--no-warnings` keeps `node:sqlite`'s experimental-feature notice off
stderr entirely, on top of it already never touching stdout (verified
in task 2) — belt and suspenders for a well-behaved MCP client.

- [ ] **Step 2: Update `plugins/newton/.claude-plugin/plugin.json`**

Two in-place edits, applied to whatever the file currently contains:

1. Parse `"version"` as semver; increment the minor component by 1,
   reset patch to 0 (e.g. `0.2.0` → `0.3.0`; if this runs before
   sub-project A's own manifest task, `0.1.0` → `0.2.0` instead — same
   rule either way).
2. If the `"description"` string does not already contain the
   substring `"newton-knowledge"`, append (with a leading space):
   `"Includes a knowledge-retrieval MCP server (newton-knowledge) grounding brainstorm/plan in indexed repo code, docs, and prior plans."`

Applied to the verified-current file, the result is:

```json
{
  "name": "newton",
  "description": "Planning framework: interview → fan-out plan writing → verification → delivery orchestration. Newton never writes implementation code; dispatched executors do. Includes a knowledge-retrieval MCP server (newton-knowledge) grounding brainstorm/plan in indexed repo code, docs, and prior plans.",
  "version": "0.3.0",
  "author": {
    "name": "Leonardo",
    "email": "leonardo.falk@hotmail.com"
  },
  "license": "UNLICENSED"
}
```

- [ ] **Step 3: Update the `newton` entry in `.claude-plugin/marketplace.json`**

Same append rule for its `description` (marketplace entries carry no
`version` field — nothing to bump there). Applied to the
verified-current file:

```json
{
  "$schema": "https://anthropic.com/claude-code/marketplace.schema.json",
  "name": "ai-marketplace",
  "description": "Leonardo's personal Claude Code plugin marketplace",
  "owner": {
    "name": "Leonardo",
    "email": "leonardo.falk@hotmail.com"
  },
  "plugins": [
    {
      "name": "newton",
      "description": "Planning framework: interview → fan-out plan writing → verification → delivery orchestration. Newton never writes implementation code; dispatched executors do. Includes a knowledge-retrieval MCP server (newton-knowledge) grounding brainstorm/plan in indexed repo code, docs, and prior plans.",
      "author": {
        "name": "Leonardo",
        "email": "leonardo.falk@hotmail.com"
      },
      "category": "productivity",
      "source": "./plugins/newton"
    }
  ]
}
```

- [ ] **Step 4: Add the derived index directory to `.gitignore`**

Current file (verified, no trailing newline):

```
# AI
.claude/settings.local.json
CLAUDE.local.md
```

Append one line, ending the file with a newline:

```
# AI
.claude/settings.local.json
CLAUDE.local.md
/plugins/newton/.newton/
```

- [ ] **Step 5: Add a README section — this server is not Newton-exclusive**

Insert a new subsection into `README.md` right after `## Installing
Newton` (before `## Adding a future plugin`):

```markdown
## Knowledge retrieval (newton-knowledge)

Newton ships an MCP server, `newton-knowledge`, indexing this repo's
code, docs, and `.ai/specs` plans into hybrid full-text + knowledge-
graph search (`search`, `get_entity`, `traverse`, `reindex`,
`status`). Claude Code sessions with the Newton plugin installed get
it automatically via `plugins/newton/.mcp.json`.

**It is not Newton-exclusive.** Any MCP-capable AI coding tool — a
Codex session, a different Claude Code project, a custom agent
harness — can attach to the same process independently:

\`\`\`json
{
  "mcpServers": {
    "newton-knowledge": {
      "type": "stdio",
      "command": "node",
      "args": ["--no-warnings", "/absolute/path/to/plugins/newton/scripts/mcp-server.ts"]
    }
  }
}
\`\`\`

Works with or without the rest of Newton: a repo with no `.ai/specs`
plans still gets full BM25 search over indexed files, just no
`plan:`/`task:` graph nodes.
```

- [ ] **Step 6: Verify the manifests still validate**

Run: `make validate`
Expected: `✔ Validation passed` for both the marketplace root and the
`newton` plugin directory — confirmed on this machine that
`claude plugin validate --strict` accepts a plugin directory
containing a `.mcp.json` alongside `plugin.json`.

- [ ] **Step 7: Commit**

```bash
git add plugins/newton/.mcp.json plugins/newton/.claude-plugin/plugin.json .claude-plugin/marketplace.json .gitignore README.md
git commit -m "$(cat <<'EOF'
feat: register the newton-knowledge MCP server in plugin manifests

.mcp.json wires the stdio server; plugin.json and marketplace.json
descriptions gain a retrieval clause, version bumped; the generated
.newton/ index directory is gitignored; README documents standalone
use by any MCP-capable AI tool, not just Newton.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
