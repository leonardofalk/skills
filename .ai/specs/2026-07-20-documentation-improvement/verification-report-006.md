---
verifies_task: 6
verdict: PASS
---

# Task Sixth — End-to-End Verification Report

## Step 1: Doc-links check

Command run (from repo root):

```
node plugins/newton/scripts/check-doc-links.ts README.md
```

Output: `doc links: OK`

Exit code: `0`

Result: **PASS**

## Step 2: Accuracy review

Fresh top-to-bottom read of `README.md` performed this run, then each
claim re-checked against the real repo state directly (not reused from
either prior report). This pass additionally grepped every backtick-
quoted path ending in `.ts`, `.json`, `.sh`, or `.yml` across the whole
file and re-verified each individually:

```
grep -noE '`[^`]*\.(ts|json|sh|yml)`' README.md
```

26 matches found, all checked:

- `.claude-plugin/marketplace.json` (lines 5, 327) — fully qualified,
  exists.
- `plugins/newton/.mcp.json` (lines 12, 236) — fully qualified, exists.
- `package.json` (line 14) — bare, but legitimately relative: the
  sentence itself states the repo *has no root* `package.json`
  (contrasted in the same sentence with `plugins/newton/package.json`),
  so "root" is the base directory the surrounding text names
  unambiguously. Confirmed: no `package.json` exists at repo root.
- `plugins/newton/package.json` (line 15) — fully qualified, exists;
  contents (`name`, `private`, `type: module`, no `engines`) match the
  claim exactly.
- `plugins/newton/scripts/lint-plan.ts` (lines 97, 106, 113, 205) —
  fully qualified, exists. (Round 1's bare-path defect stays fixed.)
- `plugins/newton/scripts/lib/prerequisites.ts` (line 105) — fully
  qualified, exists.
- `newton.yml` (lines 116, 120, 125, 166, 207, 283) — bare, but
  legitimately relative: every occurrence describes the *consuming
  project's own* root config file ("an optional `newton.yml` at the
  consuming project's root"), which has no fixed path inside this
  repo by definition. Consistent, unambiguous usage throughout.
- `plugins/newton/scripts/lib/config.ts` (line 121) — fully qualified,
  exists; `loadConfig()`/`defaultConfig()`/`mergeConfig()` all present
  and confirmed by direct read.
- `plugins/newton/scripts/plan-status.ts` (line 186) — fully
  qualified, exists. **Round 2's bare `plan-status.ts` defect is
  confirmed fixed.**
- `plugins/newton/scripts/plan-waves.ts` (line 220) — fully qualified,
  exists. **Round 2's under-qualified `scripts/plan-waves.ts` defect is
  confirmed fixed.**
- `plugins/newton/scripts/lib/store.ts`, `indexer.ts`, `search.ts`,
  `graph.ts` (lines 304–307) — all fully qualified, all exist.
  **Round 2's bare module-name defect in the data-locality paragraph is
  confirmed fixed.**
- `.claude-plugin/plugin.json` (line 326) — bare, but legitimately
  relative: it appears in "Adding a future plugin" step 1, in "Create a
  new `plugins/<name>/` directory with its own
  `.claude-plugin/plugin.json`" — the immediately preceding
  `plugins/<name>/` makes the base directory unambiguous.

No unqualified or ambiguous script/config path was found anywhere else
in the file. Every defect flagged in rounds 1 and 2 is now fixed, and
this fresh full-file sweep found no new occurrences.

Checklist:

- **Requirements section (Task 2): PASS.** `Makefile`'s `test` target
  runs `node --test --experimental-test-coverage
  --test-coverage-include='plugins/newton/scripts/lib/**' ...
  "plugins/newton/tests/*.test.ts"`. `plugins/newton/.mcp.json` invokes
  `node --no-warnings ${CLAUDE_PLUGIN_ROOT}/scripts/mcp-server.ts`.
  `plugins/newton/package.json` sets only `name`, `private`, and
  `type: module` with no `engines` field. No root `package.json` or
  `.nvmrc` exists. All match the Requirements section's claims exactly.

- **Project Structure section (Task 2): PASS.** Every path in the
  directory map re-verified to exist this run: `.ai/specs`,
  `.claude-plugin/marketplace.json`, `.newton` (gitignored via
  `/.newton/` in `.gitignore`), `plugins/newton/.claude-plugin/
  plugin.json`, `plugins/newton/.mcp.json`, `plugins/newton/hooks/
  hooks.json`, `plugins/newton/scripts`, `plugins/newton/scripts/lib`,
  `plugins/newton/skills` (brainstorm/plan/work, each with a
  `SKILL.md`), `plugins/newton/tests`, `scripts/hooks/pre-commit`,
  `scripts/validate-plugins.sh`, `AGENTS.md`, `CLAUDE.md`, `Makefile`,
  `README.md`. No stale or missing path found.

- **Newton feature list (Task 3): PASS.** Re-read all three SKILL.md
  files fresh this run (`plugins/newton/skills/brainstorm/SKILL.md`,
  `plugins/newton/skills/plan/SKILL.md`,
  `plugins/newton/skills/work/SKILL.md`). README's summaries (one
  writer subagent per task always; deterministic lint plus per-task
  verifier agents with a bounded rewrite loop; DAG-derived parallel
  dispatch waves with `before_task`/`after_task` hooks; per-task
  commits; one consolidated end-of-run report) match each skill's
  documented Process/Pipeline/Delivery Loop exactly. The
  cross-plan-prerequisites bullet matches `plan/SKILL.md`'s Entry Gate,
  and `checkPrerequisites()` is confirmed present in
  `plugins/newton/scripts/lib/prerequisites.ts`, wired into
  `plugins/newton/scripts/lint-plan.ts`. Every script path cited in
  this section is fully qualified.

- **`newton.yml` example (Task 3): PASS.** Every field and value in the
  shown YAML re-diffed line-by-line against `defaultConfig()` in
  `plugins/newton/scripts/lib/config.ts` (read fresh this run):
  `plan.task_size.warn_kb: 16`, `plan.task_size.fail_kb: 32`,
  `plan.rewrite_attempts: 2`, `work.commit_per_task: true`,
  `context_monitor.warn_at: 0.5`, `knowledge.roots: ['.']`,
  `knowledge.exclude_dirs: [node_modules, .git, .newton, dist, build]`,
  `knowledge.chunk_lines: 60`, `knowledge.chunk_overlap: 10`,
  `knowledge.default_top_k: 8`. Exact match, no drift.

- **Quickstart walkthrough (Task 4): PASS.** The three typed
  slash-command lines (`/newton:brainstorm ...`, `/newton:plan
  .ai/specs/2026-07-21-healthz-endpoint`, `/newton:work
  .ai/specs/2026-07-21-healthz-endpoint`) are all typeable as written
  with no invented flags or subcommands. All internal script-path
  references in this section — line 186's
  `plugins/newton/scripts/plan-status.ts` and line 220's
  `plugins/newton/scripts/plan-waves.ts` — are now fully qualified from
  the repo root and confirmed to exist. Round 2's two defects here
  (bare `plan-status.ts`, under-qualified `scripts/plan-waves.ts`) are
  fixed.

- **Knowledge-graph internals section (Task 5): PASS.** Re-verified
  against `plugins/newton/scripts/lib/store.ts`,
  `plugins/newton/scripts/lib/indexer.ts`, and
  `plugins/newton/scripts/lib/search.ts`: the `files`/`chunks` (FTS5
  virtual table)/`entities`/`relations` schema, `bm25(chunks)` scoring
  with `snippet()`-highlighted excerpts, entity id formats
  (`file:<path>`, `plan:<slug>`, `task:<slug>:<n>`), and
  `has_task`/`requires`/`touches` relation kinds all match the README's
  description with no invented APIs found. The data-locality claim
  (`.newton/knowledge.db` relative to project root, created on first
  open, no outbound network call) matches `config.ts`/`store.ts`.
  Every script path cited in this section
  (`plugins/newton/scripts/lib/store.ts`, `indexer.ts`, `search.ts`,
  `graph.ts`) is fully qualified and confirmed to exist. Round 2's bare
  module-name defect here is fixed.

- **No orphaned cross-references: PASS.** `README.md` contains no
  in-document anchor links (`[text](#...)`) at all — confirmed by a
  direct grep this run — so there are no internal cross-references
  left to validate beyond what Step 1's script already checked.

- **Path qualification sweep (new for this pass): PASS.** All 26
  backtick-quoted `.ts`/`.json`/`.sh`/`.yml` matches in the entire file
  were individually re-verified above; each is either fully qualified
  and real, or one of the two legitimately-relative cases
  (`package.json` describing its own absence at repo root;
  `.claude-plugin/plugin.json` in the new-plugin-directory sentence
  where `plugins/<name>/` is the immediate, unambiguous context). No
  unqualified, ambiguous, or non-existent path remains anywhere in the
  file.

## Verdict

**PASS**

Step 1 exited 0, and every Step 2 bullet passed on this fresh,
independent re-verification, including a full-file sweep of every
backtick-quoted script/config path (not just the spots fixed in prior
rounds). All defects reported in rounds 1 (bare `lint-plan.ts`
references) and 2 (bare `plan-status.ts`, under-qualified
`plugins/newton/scripts/plan-waves.ts`, bare `store.ts`/`indexer.ts`/
`search.ts`/`graph.ts` in the data-locality paragraph) are confirmed
fixed, and no new or previously unnoticed defect was found in this
round.
