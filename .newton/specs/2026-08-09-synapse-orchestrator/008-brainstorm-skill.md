---
task: 8
slug: brainstorm-skill
requires: [6, 7]
status: done
model: opus
effort: high
skills: []
files:
  - plugins/synapse/skills/brainstorm/SKILL.md
---

# Task Eight — Brainstorm skill

Read `000-overview.md` first.

Decision 8 keeps `newton:brainstorm` unmodified, with Synapse playing
its "user" role; decision 9 splits that role across two independent
subagents per question — the interviewee (`newton:brainstorm` itself,
unchanged) and a challenger blind to its reasoning; decision 10 caps
challenger pushback at 2 rounds per question and 2 rounds on the final
overview-approval pass; decision 16 names `synapse:brainstorm` as one
of Synapse's four skills. This task builds the adversarial-loop
orchestrator that tasks 006 and 007 deliberately deferred to it: task
006 (`synapse:intake`) is what produces the `DemandItem` this skill's
run starts from, and task 007 (`challenger-agent`) shipped the
`ChallengeTracker` bookkeeping class and the `challenger-prompt.md`
template this skill is the first and only consumer of. This task has
no script and no test — it is a pure orchestration prompt (`SKILL.md`),
the same treatment task 006 gave its own `SKILL.md` and task 007 gave
`challenger-prompt.md`: one checkbox step that writes the file's full
content, since prose consumed by an LLM agent, not by a compiler or
test runner, isn't unit-testable.

## Interfaces

This skill's only interface is its own invocation contract. It
receives exactly one `DemandItem` (task 2's `./lib/types.ts`: `ref`,
`title`, `body`, `comments`, `url` — only `title`, `body`, and
`comments` are ever rendered into a prompt this skill sends; `ref` and
`url` are not) from `synapse:intake` (task 6), once per run, and
produces exactly one approved Newton plan overview at
`.newton/specs/<date>-<slug>/000-overview.md` with `status: approved`,
ready for `newton:plan`. There is no other output and no partial
result.

It consumes two things task 007 already shipped:

- `plugins/synapse/scripts/lib/challenger-loop.ts`'s `ChallengeTracker`
  — `constructor(maxRounds = DEFAULT_MAX_CHALLENGE_ROUNDS)`,
  `shouldChallenge(questionKey): boolean`, `recordRound(questionKey):
  void`, `roundsSoFar(questionKey): number`, where
  `DEFAULT_MAX_CHALLENGE_ROUNDS` is `2`.
- `plugins/synapse/skills/brainstorm/references/challenger-prompt.md`
  — a slot-fill template with exactly three slots, `{{question}}`,
  `{{recommended_answer}}`, and `{{seed_idea}}`. The filled template
  becomes a fresh subagent's entire prompt, and its reply is always
  exactly one of two literal prefixes, `ACCEPT:` or `COUNTER:` — never
  a third shape, never a question back.

## Steps

- [ ] **Step 1: Write `plugins/synapse/skills/brainstorm/SKILL.md`**

  No test needed: this is a prose orchestration prompt consumed by an
  LLM agent, not code consumed by a compiler or test runner — the same
  treatment task 006 gave `skills/intake/SKILL.md` and task 007 gave
  `challenger-prompt.md`. Write exactly this content:

  ```markdown
  ---
  name: brainstorm
  description: Use when synapse:run has a DemandItem from synapse:intake and needs an approved Newton plan overview produced non-interactively, with no human answering questions — drives newton:brainstorm's own interview end-to-end by playing its "user" role through two independent subagents (an unmodified newton:brainstorm interviewee, and a skeptical challenger that never sees the interviewee's reasoning), bounded at 2 pushback rounds per question and 2 on the final approval pass.
  model: opus
  effort: xhigh
  allowed-tools: Read, Agent, SendMessage
  metadata:
    author: Leonardo <leonardo.falk@hotmail.com>
    created_at: 2026-08-09
    updated_at: 2026-08-09
  ---

  # Synapse Brainstorm

  Drive `newton:brainstorm` to an approved plan overview with no human
  in the loop. You never design anything yourself and never answer a
  question yourself — you relay `newton:brainstorm`'s own recommended
  answers, adversarially tested by a blind challenger, back to
  `newton:brainstorm` until it writes and self-approves an overview.

  ## Interfaces

  Input: one `DemandItem` (`ref`, `title`, `body`, `comments`, `url`)
  from `synapse:intake`, once per run — only `title`, `body`, and
  `comments` are ever rendered into a prompt this skill sends. Output:
  exactly one `.newton/specs/<date>-<slug>/000-overview.md` at
  `status: approved`. Consumes `ChallengeTracker` from
  `../../scripts/lib/challenger-loop.ts` (`shouldChallenge`,
  `recordRound`, default 2 rounds per key) and the slot-fill template
  at `references/challenger-prompt.md` (`{{question}}`,
  `{{recommended_answer}}`, `{{seed_idea}}`, replying `ACCEPT:` or
  `COUNTER:`).

  ## Process

  1. **Dispatch the interviewee.** Render the `DemandItem` as plain
     text — `title`, then `body`, then each `comments` entry in order,
     the same rendering `references/challenger-prompt.md` expects for
     `{{seed_idea}}`. Dispatch a subagent via `Agent`
     (`subagent_type: general-purpose`, `model: opus`,
     `run_in_background: false`) whose prompt is: read and
     follow `plugins/newton/skills/brainstorm/SKILL.md`'s own process
     in full, using the rendered text above as the seed idea in place
     of a live human's own words, with one added constraint layered on
     top of that skill's own "one question at a time" rule — after
     stating exactly one question with its recommended answer and the
     reasoning behind it, STOP and wait for a reply in this same
     conversation; never ask a second question in the same turn, and
     never assume what the reply will be. The `Agent` tool exposes no
     parameter to set reasoning effort directly, so the referenced
     skill's own `effort: xhigh` frontmatter cannot be replicated
     exactly — `model: opus` is the closest real lever the tool's
     schema offers, so that is what this dispatch sets. Call this the
     **interviewee agent** and keep addressing the same one for the
     rest of the run.

  2. **Per-question challenge loop.** Read the interviewee's latest
     message. If it does not yet contain a question with a recommended
     answer — e.g. it is still narrating grounding or a scope-check —
     reply via `SendMessage` with a short acknowledgement ("continue")
     and read its next message; never invoke the challenger on a
     non-question message. Once a message contains a question, extract
     the question text into `{{question}}` and the recommended answer
     plus its stated rationale into `{{recommended_answer}}` — both are
     already present in the interviewee's own message, since its
     process mandates "one question at a time, with a recommended
     answer and why." This is a reading-comprehension task, not a
     parser to engineer. Use one `ChallengeTracker` instance for the
     whole run, keyed by a short slug of the question text (its first
     ~40 characters), at the default `maxRounds`.

  3. **Consult the challenger.** If `tracker.shouldChallenge(questionKey)`
     is `true`: read `references/challenger-prompt.md` and dispatch a
     fresh subagent via `Agent` (`subagent_type: general-purpose`,
     `run_in_background: false`) whose prompt is that template with
     `{{question}}`, `{{recommended_answer}}`, and `{{seed_idea}}` (the
     same rendered `DemandItem` text from step 1) filled in, then call
     `tracker.recordRound(questionKey)`. If the reply starts `ACCEPT:`,
     send the interviewee the recommended answer verbatim via
     `SendMessage`. If it starts `COUNTER:`, send the interviewee the
     challenger's counter-proposal instead — never the recommended
     answer.

  4. **Forced acceptance.** If `tracker.shouldChallenge(questionKey)` is
     `false` (2 rounds already spent on this question), send the
     interviewee the original recommended answer via `SendMessage`
     without consulting the challenger again.

  5. **Repeat.** Loop steps 2–4 until the interviewee's message is no
     longer a per-question exchange but a design summary requesting
     approval to write the overview.

  6. **Final approval pass.** Consult the challenger exactly as in
     step 3, keyed by the fixed key `'__overview_approval__'`, with
     `{{question}}` set to the interviewee's design summary and
     `{{recommended_answer}}` set to "approve the design as proposed."
     Round 1: if the reply starts `ACCEPT:`, send the interviewee
     approval via `SendMessage` and go straight to the write-and-ask
     step below. If it starts `COUNTER:`, send the interviewee the
     challenger's counter-proposal via `SendMessage` as a design
     revision instead of approval — round 1 of 2 on the
     `'__overview_approval__'` key — and let it reply with a revised
     summary. Round 2: consult the challenger again on that revised
     summary, same key, round 2 of 2 — this mirrors the per-question
     loop's forced-acceptance logic (step 4) applied to the approval
     pass: on `ACCEPT`, send the interviewee approval via `SendMessage`;
     on a second `COUNTER:`,
     `tracker.shouldChallenge('__overview_approval__')` is now `false`
     (2 rounds spent), so send the interviewee approval of whatever
     summary is currently on the table via `SendMessage` without
     consulting the challenger a third time. Either way, the
     interviewee then writes `000-overview.md`
     (`status: draft`) itself and asks whether the written file is
     correct — approve that in the same turn too, with no further
     challenger round, since the design it reflects was just approved
     (or forced-accepted). The interviewee then runs its own
     `plan-status.ts <plan-dir> overview approved` command itself, per
     its own unmodified process; this skill never runs that command a
     second time.

  7. **Report.** State the resulting plan directory path and a
     one-line summary of which question(s) actually used a `COUNTER:`
     reply — i.e. where the final answer sent differed from
     `newton:brainstorm`'s own original recommendation — as the audit
     trail of where the adversarial pass changed the outcome.

  ## Hard Gates

  - Never answer a question yourself: every reply sent to the
    interviewee is either `newton:brainstorm`'s own recommended answer
    or the challenger's counter-proposal, never invented ad hoc by the
    agent running this skill.
  - Never skip the challenger consult while
    `tracker.shouldChallenge(questionKey)` is `true`, even when the
    recommended answer looks obviously correct.
  - Never exceed `DEFAULT_MAX_CHALLENGE_ROUNDS` (2) rounds on any one
    question, or on the final overview-approval pass.
  - Never write `000-overview.md` or run `plan-status.ts` yourself —
    the interviewee agent does both, per its own unmodified process.
  ```

- [ ] **Step 2: Hand off the file for staging**

  This task's executor does not run git commands. Once Step 1 is
  complete, the orchestrator stages exactly the one file listed in
  this task's frontmatter: `plugins/synapse/skills/brainstorm/SKILL.md`.
