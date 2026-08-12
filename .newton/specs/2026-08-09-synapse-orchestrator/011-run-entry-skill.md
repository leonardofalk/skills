---
task: 11
slug: run-entry-skill
requires: [8, 10]
status: done
model: sonnet
effort: medium
skills: []
files:
  - plugins/synapse/skills/run/SKILL.md
  - plugins/synapse/skills/run/references/report-template.md
---

# Task Eleven — Run entry skill

Read `000-overview.md` first.

Decision 16 names `synapse:run` as Synapse's human-facing entry
point, chaining the other three skills; Decision 4 lets a search
query resolve to more than one issue, so this task's own
`DemandItem[]` loop is not optional scaffolding — it is the only
place in the whole plan that ever has to handle more than one item
per invocation. The overview's own architecture diagram draws one
linear chain (`RUN → INTAKE → BRAIN → SHIP`), which only tells the
truth for a single-item run. `synapse:ship`'s own design (task 10)
checks out a branch and opens a PR in the current working directory
— running two ship rounds concurrently in that same working tree
would race on `git checkout`/`git push`. The only safe reading, and
the one this task implements: `synapse:intake` may return more than
one item, `synapse:run` processes them **sequentially**, one item's
complete `synapse:brainstorm` → `synapse:ship` pipeline (`promoted`,
`escalated`, or `ship-refused`) fully finishing before the next
item's pipeline starts — never concurrently. Zero items back from
`synapse:intake` is not an error — task 6's own `SKILL.md` already
stops and reports that itself; this task's job is only to relay that
into one report and stop, never to treat it as a failure.

This task builds no script and no test: both deliverables are prose
consumed by an LLM agent, not by a compiler or a test runner, so
neither is unit-testable — the same treatment task 006 gave its own
`SKILL.md`, task 008 gave its own `SKILL.md`, and task 007 gave
`challenger-prompt.md`. One checkbox step per file, each writing that
file's full content.

## Interfaces

### Consumed — `synapse:intake` (task 6, already shipped; not in this
task's `requires:` because task 8 already requires task 6
transitively — see `000-overview.md`'s task dependency table)

Invoked via the Skill tool with the raw input string as its sole
argument. Its own `Process`/`Hard Gates`
(`plugins/synapse/skills/intake/SKILL.md`, verbatim) already decide
the only three outcomes this task branches on — this task never
re-implements any of them:

- Exit `0`, stdout `{ "items": [...] }`, `items.length >= 1`: capture
  the parsed array. Each element is a `DemandItem` (task 2's
  `./lib/types.ts`): `{ ref: string; title: string; body: string;
  comments: string[]; url: string }`.
- Exit `0`, `items.length === 0`: `synapse:intake` has already
  "stopped and reported that no matching issues were found" per its
  own Process step 2. This task relays that into its own "Nothing to
  do" report bucket, never retries or widens the query.
- Nonzero exit: `synapse:intake` has already "relayed stderr verbatim
  and stopped" per its own Process step 3 (Decision 14's
  branch-protection gate refusing, or a `gh` resolution failure).
  This task relays that same message into its own "Nothing to do"
  report bucket, never works around it.

### Consumed — `synapse:brainstorm` (task 8, `requires: [8]`)

Invoked via the Skill tool once per `DemandItem`, that single item
being its entire seed (task 8's Interfaces: it "receives exactly one
`DemandItem`... only `title`, `body`, `comments` are ever rendered").
Per task 8's own Process steps 4 and 6 (forced acceptance, final
approval pass), it always converges — there is no failure branch to
handle. Its terminal Report (task 8's Process step 7) is always: the
resulting plan directory path, plus a one-line summary of which
question(s), if any, actually used a `COUNTER:` reply.

### Consumed — `synapse:ship` (task 10, `requires: [10]`)

Invoked via the Skill tool once per plan directory `synapse:brainstorm`
just produced (`status: approved`). Its own Entry Gate re-runs task
5's `preflight.ts`; a hard refusal there produces no PR at all — a
fourth outcome distinct from the two below. Otherwise it always ends
in exactly one of:

- **Promoted**: a non-draft PR. Report: the PR URL.
- **Escalated**: a draft PR stays open. Report: the plan directory,
  the PR URL, and the reason — a `spec`-criterion finding, or 2
  retries exhausted (task 10's `RetryTracker`,
  `DEFAULT_MAX_RETRY_ATTEMPTS = 2`).

### Produced — `plugins/synapse/skills/run/references/report-template.md`

Consumed by this same `SKILL.md`'s own final Process step — the same
relationship `plugins/newton/skills/work/references/report-template.md`
has to `newton:work`'s own `SKILL.md`, and task 7's
`challenger-prompt.md` has to task 8's `SKILL.md`.

## Scope

In scope, owned by `plugins/synapse/skills/run/SKILL.md` alone:
taking the human's raw input string, calling `synapse:intake` once,
looping sequentially over every `DemandItem` it returns, calling
`synapse:brainstorm` then `synapse:ship` once each per item via the
Skill tool, and producing one consolidated report at the end using
`references/report-template.md`.

Out of scope, by name and owner:

- Parsing or routing the raw input string — `synapse:intake`'s
  `scripts/intake.ts` (task 6) alone.
- The adversarial interview itself — `synapse:brainstorm` (task 8)
  alone.
- Branch/commit/PR creation, the self-review pipeline, and the
  promote/retry/escalate decision — `synapse:ship` (task 10) alone.

This task reimplements none of their internals; it only chains their
already-complete Skill-tool invocations and reports on exactly what
each one actually returned.

## Steps

- [ ] **Step 1: Write `plugins/synapse/skills/run/SKILL.md`**

  No test needed: prose orchestration prompt consumed by an LLM
  agent, not by a compiler or a test runner — same treatment task 006
  gave `skills/intake/SKILL.md` and task 008 gave
  `skills/brainstorm/SKILL.md`. Write exactly this content:

  ```markdown
  ---
  name: run
  description: Use as Synapse's human-facing entry point when a raw GitHub issue reference or search query needs to become a promoted (or escalated) pull request end-to-end with no human answering questions along the way — resolves the input via synapse:intake, then runs synapse:brainstorm followed by synapse:ship sequentially over every resulting DemandItem, never in parallel, since synapse:ship checks out a branch and opens a PR in the current working directory, and produces one consolidated report covering every outcome: promoted, escalated, ship-refused, or nothing to do.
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
  ```

- [ ] **Step 2: Write `plugins/synapse/skills/run/references/report-template.md`**

  No test needed, for the same reason as Step 1 — this file is the
  prose template `SKILL.md`'s own Process step 5 reads and fills in,
  the same relationship
  `plugins/newton/skills/work/references/report-template.md` has to
  `newton:work`'s own `SKILL.md`. Write exactly this content:

  ```markdown
  # Synapse Run Report Template

  One report at the end of a `synapse:run` run, covering every item
  `synapse:intake` resolved and the outcome of running each item's
  own `synapse:brainstorm` → `synapse:ship` pipeline to completion:

      ## Synapse run report: <raw input>

      | Item | Ref | Outcome | Plan dir | PR |
      | ---- | --- | ------- | -------- | -- |
      | 1    | owner/repo#42 | promoted     | <plan-dir> | <PR URL> |
      | 2    | owner/repo#43 | escalated    | <plan-dir> | <PR URL> |
      | 3    | owner/repo#44 | ship-refused | <plan-dir> | —        |

      **Escalations**
      - Item 2 (<ref>): <reason from synapse:ship's own report — a
        `spec`-criterion finding, or 2 retries exhausted>. Plan dir
        <plan-dir>, draft PR <PR URL> stays open for a human
        decision, never another automatic pass.

      **Ship refusals**
      - Item 3 (<ref>): `synapse:ship`'s own Entry Gate refused
        before opening any PR — <refusal message, verbatim>. Plan
        dir <plan-dir> stays at `status: ready`; no PR exists to
        review.

      **Brainstorm counters**
      - Item 1 (<ref>): <one-line summary of which question(s), if
        any, used a `COUNTER:` reply, from synapse:brainstorm's own
        Report>. Omit an item's line entirely when its brainstorm
        pass never countered.

      **Nothing to do**
      - <raw input>: <reason — either "matched zero issues" or the
        `stderr` relayed verbatim from a `synapse:intake` refusal>.
        The table above is empty; no item was ever processed.

      **Suggested next actions**
      - The single most useful thing the user should do first.

  Keep notes to one line each; the labeled sections above carry the
  detail. Report facts (plan dir paths, PR URLs, exit reasons), not
  reassurance. Omit any section above whose bucket is empty for this
  run — never print an empty "Escalations" or "Ship refusals" heading
  with nothing under it. "Nothing to do" and the item table are
  mutually exclusive: `synapse:intake` either terminates the whole
  run before any item exists (fill in "Nothing to do" only), or it
  returns one or more items and the table plus the per-item sections
  below it get filled in instead.
  ```

- [ ] **Step 3: Hand off files for staging**

  This task's executor does not run git commands. Once Steps 1-2 are
  complete, the orchestrator stages exactly the files listed in this
  task's frontmatter:

  - `plugins/synapse/skills/run/SKILL.md`
  - `plugins/synapse/skills/run/references/report-template.md`
