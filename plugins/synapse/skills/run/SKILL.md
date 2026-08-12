---
name: run
description: Use as Synapse's human-facing entry point when a raw GitHub issue reference or search query needs to become a promoted (or escalated) pull request end-to-end with no human answering questions along the way — resolves the input via synapse:intake, then runs synapse:brainstorm followed by synapse:ship sequentially over every resulting DemandItem, never in parallel, since synapse:ship checks out a branch and opens a PR in the current working directory, and produces one consolidated report covering every outcome — promoted, escalated, ship-refused, or nothing to do.
model: sonnet
effort: medium
allowed-tools: Read
metadata:
  author: Leonardo <leonardo.falk@hotmail.com>
  created_at: 2026-08-09
  updated_at: 2026-08-09
---

# Synapse Run

Take a human's raw GitHub issue reference or search query and drive
it, unattended, all the way to a promoted (or escalated) pull
request — or a clear report that there was nothing to do. You never
resolve, interview, or ship anything yourself; you only chain
`synapse:intake`, `synapse:brainstorm`, and `synapse:ship`, in that
order, via the Skill tool, and report on exactly what each one
actually returned.

## Process

1. **Take the raw input.** This skill's sole input is the human's
   raw issue reference or search query string, exactly as supplied
   by the caller — never edited, split, or pre-parsed here; that is
   `synapse:intake`'s job alone.
2. **Resolve.** Invoke `synapse:intake` (task 6, unmodified) via the
   Skill tool, passing that raw string as its input. Its own
   Process already performs Decision 14's branch-protection gate
   before doing anything else, so this skill adds no gate of its
   own ahead of it.
   - Nonzero exit: `synapse:intake` has already relayed its
     `stderr` verbatim and stopped (its own Process step 3 —
     Decision 14's gate refusing, or a `gh` resolution failure).
     Record that exact message as this run's "Nothing to do"
     reason and skip straight to step 5 — never retry, never
     resolve manually.
   - Exit `0` with zero items: `synapse:intake` has already stopped
     and reported that no matching issues were found (its own
     Process step 2). Record "matched zero issues" as this run's
     "Nothing to do" reason and skip straight to step 5 — an empty
     seed is never passed to `synapse:brainstorm`.
   - Exit `0` with `items.length >= 1`: capture the parsed
     `DemandItem[]` array (`ref`, `title`, `body`, `comments`,
     `url` per item) and continue to step 3.
3. **Process each item, one at a time, never in parallel.**
   `synapse:ship` checks out a branch and opens a PR in the current
   working directory; running two ship rounds concurrently in the
   same working tree would race on `git checkout`/`git push`. For
   each `DemandItem`, in the order `synapse:intake` returned them,
   finish this entire sub-sequence before starting the next item's:
   a. Invoke `synapse:brainstorm` (task 8, unmodified) via the
      Skill tool, giving it that one `DemandItem` as its entire
      seed. It always converges — task 8's forced-acceptance step
      means there is no failure branch to handle. Record its
      Report verbatim: the approved plan directory path, and the
      one-line summary of which question(s), if any, actually used
      a `COUNTER:` reply.
   b. Invoke `synapse:ship` (task 10, unmodified) via the Skill
      tool, passing that plan directory path. Record whichever of
      its possible outcomes actually happened:
      - Its own Entry Gate (a re-run of `preflight.ts`) refuses: no
        PR was ever opened. Record this item as `ship-refused`,
        with the refusal message.
      - It promotes: record this item as `promoted`, with the PR
        URL.
      - It escalates: record this item as `escalated`, with the
        plan directory, the PR URL, and the reason (a
        `spec`-criterion finding, or 2 retries exhausted).
   c. Append one row to this run's item table (below) for this
      item before moving to the next.
4. **Repeat step 3** until every item `synapse:intake` returned has
   been processed.
5. **Report.** Read
   `${CLAUDE_PLUGIN_ROOT}/skills/run/references/report-template.md`
   and fill it with exactly what was recorded above — one report
   at the end of the run, never a drip-feed per item.

## Hard Gates

- Never parse, route, or resolve the raw input yourself — that
  logic belongs entirely to `synapse:intake` (task 6).
- Never conduct the adversarial interview yourself, never answer a
  `newton:brainstorm` question yourself — that belongs entirely to
  `synapse:brainstorm` (task 8).
- Never create a branch, commit, or PR yourself, never decide
  promote/retry/escalate yourself — that belongs entirely to
  `synapse:ship` (task 10).
- Never run two items' brainstorm→ship pipelines concurrently —
  always finish one item's pipeline fully (`promoted`, `escalated`,
  or `ship-refused`) before starting the next, to avoid racing
  `synapse:ship`'s own `git checkout`/`git push` in one working
  tree.
- Never invoke `synapse:brainstorm` on an empty or fabricated seed
  — skip straight to the report when `synapse:intake` found zero
  items or refused.
- Never report an outcome for an item whose pipeline has not
  actually finished — every row reflects `synapse:ship`'s own real
  terminal state, never a guess.
