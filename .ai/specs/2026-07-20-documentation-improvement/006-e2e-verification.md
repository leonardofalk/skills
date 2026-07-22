---
task: 6
slug: e2e-verification
requires: [5]
status: done
model: sonnet
effort: medium
files:
  - .ai/specs/2026-07-20-documentation-improvement/verification-report-006.md
---

# Task Sixth — End-to-End Verification

Read `000-overview.md` first.

## Interfaces

**Consumes:**

- The fully-edited `README.md` produced by Tasks 2–5 (structure and
  prerequisites, feature sync and `newton.yml` example, quickstart
  walkthrough, knowledge-graph internals) — the final state of the
  file, not any intermediate version.
- The `plugins/newton/scripts/check-doc-links.ts` CLI from Task 1.

**Produces:** This task's sole deliverable is a **verification report
file written to this plan's own directory**:
`.ai/specs/2026-07-20-documentation-improvement/verification-report-006.md`.
That path is the sole entry in this task's `files:` frontmatter above
— this task writes (or overwrites) that one plan artifact and no
other tracked project file. The filename deliberately does not match
Newton's task-file glob (`^\d{3}-[a-z][a-z0-9-]*\.md$` in
`plugins/newton/scripts/lib/plan.ts`), which a first execution attempt
discovered the hard way: `006-verification-report.md` was picked up by
`loadPlanDir` as a supposed task file and rejected for missing a
`files:` field of its own. The report records, for this run: the
exact command executed and its exit code (Step 1), the checklist of
factual claims verified against the repo with per-item pass/fail
(Step 2), and a final overall PASS/FAIL verdict (Step 3). If any
check fails, this task's own status stays `pending`/blocked rather
than being marked done — do not mark this task complete while the
report records a FAIL.

## Steps

- [ ] **Step 1: Run the deterministic doc-links check.**

  From the repo root, run:

  ```
  node plugins/newton/scripts/check-doc-links.ts README.md
  ```

  This is the same invocation this plan's `work.after_task` hook
  runs after every task (`script:plugins/newton/scripts/check-doc-links.ts`,
  `continue_on_error: false`), so this step is a final rerun on the
  fully-assembled README rather than a new check. (Assumption, noted
  here because Task 1's file did not exist yet at the time this task
  was written: the CLI takes the target file as a positional
  argument and exits non-zero on any broken path/link reference. If
  Task 1's actual implementation requires a different flag or a glob
  instead of a literal filename, use the invocation documented in
  `.ai/specs/2026-07-20-documentation-improvement/001-doc-links-script.md`
  instead of the one above.) Record the exact command run and its
  exit code in the report under a `## Step 1: Doc-links check`
  heading. A non-zero exit is a hard failure for this task — do not
  proceed to mark verification as passing.

- [ ] **Step 2: Do a fresh-read accuracy review of the final `README.md`.**

  Read `README.md` top to bottom as if seeing it for the first time,
  then check each claim below against the real repo state (not
  against memory of what a prior task's diff was supposed to do) and
  record pass/fail for each in the report under a `## Step 2:
  Accuracy review` heading:

  - **Requirements section (Task 2):** the stated Node version and
    Claude Code dependency match what `Makefile`,
    `plugins/newton/package.json`, and `plugins/newton/.mcp.json`
    actually require or invoke.
  - **Project Structure section (Task 2):** every path shown in the
    directory map exists in the repo (`.ai/specs/`,
    `.claude-plugin/marketplace.json`, `.newton/` gitignore entry,
    `plugins/newton/.claude-plugin/plugin.json`,
    `plugins/newton/.mcp.json`, `plugins/newton/hooks/hooks.json`,
    `plugins/newton/scripts/lib/`, `plugins/newton/skills/`,
    `plugins/newton/tests/`, `scripts/hooks/pre-commit`,
    `scripts/validate-plugins.sh`), and no path shown is stale or
    missing.
  - **Newton feature list (Task 3):** the bullet list under
    "Installing Newton" accurately names the three skills
    (`brainstorm`, `plan`, `work`) and their behavior as described in
    `plugins/newton/skills/brainstorm/SKILL.md`,
    `plugins/newton/skills/plan/SKILL.md`, and
    `plugins/newton/skills/work/SKILL.md` — no claimed behavior (e.g.
    parallel dispatch, per-task commits, hook execution) that the
    skill files don't actually describe.
  - **`newton.yml` example (Task 3):** every value shown (task size
    budgets, rewrite attempts, commit-per-task, context-monitor
    threshold, knowledge defaults) matches
    `defaultConfig()` in `plugins/newton/scripts/lib/config.ts`
    exactly — field names, nesting, and values.
  - **Quickstart walkthrough (Task 4):** every command shown
    (`claude plugin marketplace add ...`, `claude plugin install
    newton`, and any `newton:brainstorm`/`newton:plan`/`newton:work`
    invocation shown) is one that could actually be typed as written,
    with no invented flags or subcommands not present in the skill
    files.
  - **Knowledge-graph internals section (Task 5):** the description
    of indexing (SQLite + FTS5 BM25, entity types indexed, when
    `reindex` runs vs. staying stale) matches
    `plugins/newton/scripts/lib/store.ts`,
    `plugins/newton/scripts/lib/indexer.ts`, and
    `plugins/newton/scripts/lib/search.ts`; and the data-locality
    claim (everything stays in `.newton/knowledge.db` relative to
    `projectRoot`, nothing leaves the machine) matches
    `plugins/newton/scripts/lib/config.ts` and
    `plugins/newton/scripts/lib/store.ts`.
  - **No orphaned cross-references:** every internal reference this
    plan's tasks added (e.g. a pointer from one README section to
    another) resolves to a heading that actually exists in the final
    file.

  Mark each bullet above pass/fail with a one-line reason in the
  report. Any single fail makes Step 2 overall a fail.

- [ ] **Step 3: Report the verification outcome.**

  Write (or overwrite) `.ai/specs/2026-07-20-documentation-improvement/verification-report-006.md`
  containing the Step 1 and Step 2 sections produced above plus a
  final `## Verdict` section stating `PASS` only if Step 1 exited 0
  and every Step 2 bullet passed, otherwise `FAIL` with the specific
  failing item(s) listed. Do not mark this task's `status` as `done`
  in this file's frontmatter unless the verdict is `PASS`; on `FAIL`,
  leave `status: pending` and list the specific README fix required
  before this task can be rerun.
