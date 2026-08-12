---
plan: synapse-orchestrator
created: 2026-08-09
status: ready
tasks: 12
hooks:
  after_work:
    - uses: script:.newton/tmp/scripts/synapse-orchestrator/verify.sh
      continue_on_error: false
      check: run "npm run validate" then "npm run test" from the repo root and exit nonzero if either command fails
---

# Synapse Orchestrator — Design

**Status:** Approved
**Date:** 2026-08-09
**Author:** Leonardo (design captured by Claude via newton:brainstorm)

## Goal

Ship `synapse`, a new Claude Code plugin that turns one GitHub issue into a
promoted (non-draft) pull request end-to-end, with no human answering
questions along the way. Synapse resolves a demand source (a single issue
reference or a GitHub search query) into a seed idea, drives
`newton:brainstorm` non-interactively through an adversarial two-agent
challenge loop to reach an approved plan overview, hands that plan to
`newton:plan`/`newton:work` unmodified to build it, then self-reviews the
result by reusing `lgtm`'s own scripts against a draft PR it opens itself —
promoting the PR out of draft when the review clears, looping back into
`newton:work` (bounded) when it doesn't, or escalating to a human when the
finding says the wrong thing was built rather than built wrong. The one
irreversible action — merging — always stays with a human, backstopped by
required branch-protection approvals Synapse verifies are configured before
it runs autonomously.

## Non-goals

- **Jira as a demand source.** Blocked today by VPN/credential/MCP
  availability on the dev machine, not by design — the demand-source
  contract stays generic (`resolveOne`/`resolveMany`) so a Jira adapter can
  plug in later via the existing corporate Jira MCP without a redesign.
- **Autonomous or scheduled triggering** — cron, webhook, issue-label
  polling. v1 is invoked manually only; a standing trigger is a V2 concern.
- **Auto-merge.** Synapse's terminal action is a promoted (non-draft) PR.
  Merging is always a human action, gated by the target repo's own required
  branch-protection approvals.
- **Modifying `newton:brainstorm`, `newton:plan`, `newton:work`, or
  `lgtm:review`'s existing code, hard gates, or hook schema.** Synapse calls
  their existing skills and scripts exactly as shipped.
- **Cowork-specific integration.** Cowork's current sandbox cannot run the
  same harness/skills/config as Claude Code; Synapse targets Claude Code
  (like `newton` and `lgtm` already do) until that changes.
- **ML-based learning from human PR review feedback.** A distinct,
  sequentially-later idea — it needs Synapse's own reviewed PRs as data
  before it can exist — brainstormed separately, not part of this plan.
- **Cross-repo operation.** Synapse always targets the repo it is invoked
  in, matching how `newton:work`/`lgtm:review` already scope themselves.

## Decisions

| #   | Decision                                                                                                                                                                                                                                                           | Rationale                                                                                                                                                                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | New top-level plugin `plugins/synapse/`, mirroring `newton`/`lgtm`'s layout                                                                                                                                                                                        | Same install/marketplace mechanism, no new harness concept                                                                                                                                                                                                                                                      |
| 2   | Runtime target is Claude Code, not Claude Cowork                                                                                                                                                                                                                   | Cowork's sandbox currently can't run the same harness/skills/config; Cowork remains an unverified future target                                                                                                                                                                                                 |
| 3   | Trigger is manual invocation only in v1                                                                                                                                                                                                                            | No polling/webhook infra, no new credentials, matches how every existing skill here is invoked; autonomous triggering deferred to V2                                                                                                                                                                            |
| 4   | Demand source v1 is GitHub only, two primitives: direct issue reference, search query (label is a query shorthand, not a third primitive)                                                                                                                          | `label:X` is already a valid GitHub search qualifier; a third code path would duplicate the query path for no gain                                                                                                                                                                                              |
| 5   | Demand-source contract (`resolveOne`/`resolveMany`) is generic; GitHub is the only shipped adapter                                                                                                                                                                 | Jira matters to the user's work and already has a private corporate MCP elsewhere — the interface must not hardcode `gh`, even though only one adapter ships now (ISP/DIP)                                                                                                                                      |
| 6   | Synapse always targets the repo it is invoked in                                                                                                                                                                                                                   | Matches `newton:work`/`lgtm:review`'s existing scope; cross-repo has no precedent to build on                                                                                                                                                                                                                   |
| 7   | `newton:plan` and `newton:work` are invoked unmodified, with no Synapse-specific wrapper skill                                                                                                                                                                     | Both are already non-interactive/deterministic; no translation layer needed                                                                                                                                                                                                                                     |
| 8   | `newton:brainstorm` is invoked unmodified; Synapse plays the "user" role in its interview                                                                                                                                                                          | Reuses the existing interview design instead of forking it                                                                                                                                                                                                                                                      |
| 9   | The "user" role is played by two independent subagents per question: `newton:brainstorm` itself (unchanged) and a "challenger" that sees only the question, the recommended answer, and the source issue text — not the reasoning that produced the recommendation | An agent that sees its own reasoning trail tends to agree with it too readily; a blind second agent reproduces real pushback, matching this environment's existing "adversarial verify" idiom                                                                                                                   |
| 10  | Challenger pushback is capped at 2 rounds per question, and 2 rounds on the final overview-approval pass                                                                                                                                                           | Mirrors `plan.rewrite_attempts: 2` already in `.newton/config.json` — bounded, and consistent with an existing convention rather than a new arbitrary number                                                                                                                                                    |
| 11  | Synapse's own control flow (self-review, draft-PR promotion, retry loop) is explicit orchestration in Synapse's own code, not wired through Newton's `after_work` hook                                                                                             | Newton's hooks configure how a plan executes, not how an external tool controls Newton; a one-shot wrap-up hook also can't drive the correction retry loop without becoming a hidden orchestrator                                                                                                               |
| 12  | Single GitHub identity for both pushing code and self-reviewing (no separate reviewer bot)                                                                                                                                                                         | Merge safety comes from the repo's required branch-protection approvals, external to Synapse — not from the reviewer being a distinct identity                                                                                                                                                                  |
| 13  | GitHub rejects an `APPROVE`/`REQUEST_CHANGES` review from the same identity that opened the PR (verified: 422 "Can not approve your own pull request"); `lgtm/scripts/submit-review.ts` has no fallback for this today                                             | Confirmed by reading the script — it logs `gh`'s non-zero exit and returns 2, nothing more. Synapse's own wrapper catches this specific failure and retries the same payload with `event: COMMENT`, without modifying `lgtm`'s script                                                                           |
| 14  | Before running autonomously, Synapse verifies the target repo has required-approval branch protection configured, and refuses loudly if not (same pattern as `lgtm/scripts/preflight.ts`)                                                                          | The single-identity design (decision 12) depends on that protection actually being on; it must be checked, not assumed                                                                                                                                                                                          |
| 15  | On a failing self-review (verdict `COMMENT` or `unverifiedCount > 0`), loop back into `newton:work` only, bounded at 2 attempts; escalate to a human immediately if the failing criterion is `spec`, or after 2 exhausted attempts otherwise                       | `spec` failures mean "built the wrong thing," which needs a human, not another automatic pass; other criteria are implementation-level and worth 2 bounded corrections. Never auto-escalates into `newton:plan`/`newton:brainstorm`                                                                             |
| 16  | Four skills: `synapse:intake`, `synapse:brainstorm`, `synapse:ship`, `synapse:run` (entry point chaining the three)                                                                                                                                                | Mirrors Newton's own brainstorm/plan/work split; no dedicated skill wraps `newton:plan`/`newton:work` since decision 7 needs no translation layer                                                                                                                                                               |
| 17  | No plan-specific hooks beyond this overview's own `after_work` guard-rail, no custom executors, no prerequisite plans                                                                                                                                              | `newton` and `lgtm` are already implemented and merged in this repo — nothing pending to depend on; the guard-rail hook (validate + test) follows the same pattern `lgtm-pr-review`'s own plan used, added here during drafting since it wasn't in the interview answer — flagging in case it should be dropped |

## Architecture

```mermaid
flowchart TB
    subgraph Synapse["plugins/synapse"]
        RUN["synapse:run\n(entry point)"]
        INTAKE["synapse:intake"]
        BRAIN["synapse:brainstorm\n(adversarial driver)"]
        SHIP["synapse:ship"]
    end

    ISSUE["GitHub issue\n(direct ref or search query)"] --> INTAKE
    RUN --> INTAKE --> BRAIN --> SHIP

    BRAIN <-->|turn by turn, via challenger| NB["newton:brainstorm\n(unmodified)"]
    SHIP --> NP["newton:plan\n(unmodified)"]
    SHIP --> NW["newton:work\n(unmodified)"]
    SHIP --> SR["self-review script\n(reuses lgtm scripts)"]

    SR <-->|fetch-pr, resolve-spec,\naggregate, submit-review,\nresolve-threads| LGTM["lgtm scripts\n(unmodified)"]
    SR --> PR["Draft PR on GitHub"]
    SR -->|verdict clears| PROMOTE["PR promoted,\nready for human review/merge"]
    SR -->|verdict fails, retries left| NW
    SR -->|spec failure, or retries exhausted| HUMAN["Escalate to human\n(PR stays draft)"]
```

```mermaid
sequenceDiagram
    participant Syn as synapse:brainstorm
    participant NB as newton:brainstorm
    participant Ch as challenger agent

    Syn->>NB: seed idea (issue title + body + comments, verbatim)
    loop until overview ready (max 2 pushback rounds per question)
        NB-->>Syn: question + recommended answer
        Syn->>Ch: question + recommended answer + issue text (no reasoning trail)
        Ch-->>Syn: accept, or counter-proposal
        Syn->>NB: answer (accepted or countered)
    end
    NB-->>Syn: overview drafted, requests approval
    Syn->>Ch: review written overview (max 2 rounds)
    Ch-->>Syn: approve
    Syn->>NB: approve overview + flip status via plan-status.ts
```

## Task dependency order

| #   | Slug                        | Requires      | Files touched                                                                                                                                                           | model / effort  |
| --- | --------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 001 | plugin-scaffold             | —             | `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `package.json`, `README.md`, root `.claude-plugin/marketplace.json`, root `.agents/plugins/marketplace.json` | haiku / low     |
| 002 | demand-source-contract      | 001           | `scripts/lib/types.ts`, `scripts/lib/demand-source.ts`, `tests/demand-source.test.ts`                                                                                   | sonnet / medium |
| 003 | github-issue-adapter        | 002           | `scripts/lib/github-issue.ts`, `tests/github-issue.test.ts`                                                                                                             | sonnet / medium |
| 004 | github-query-adapter        | 002           | `scripts/lib/github-query.ts`, `tests/github-query.test.ts`                                                                                                             | sonnet / medium |
| 005 | branch-protection-preflight | 001           | `scripts/preflight.ts`, `scripts/lib/gh.ts`, `tests/preflight.test.ts`                                                                                                  | sonnet / medium |
| 006 | intake-skill                | 003, 004, 005 | `skills/intake/SKILL.md`                                                                                                                                                | sonnet / medium |
| 007 | challenger-agent            | 002           | `skills/brainstorm/references/challenger-prompt.md`, `scripts/lib/challenger-loop.ts`, `tests/challenger-loop.test.ts`                                                  | opus / high     |
| 008 | brainstorm-skill            | 006, 007      | `skills/brainstorm/SKILL.md`                                                                                                                                            | opus / high     |
| 009 | self-review-script          | 001           | `scripts/self-review.ts`, `scripts/lib/review-fallback.ts`, `tests/review-fallback.test.ts`                                                                             | sonnet / medium |
| 010 | ship-skill                  | 009           | `skills/ship/SKILL.md`, `scripts/lib/retry-state.ts`, `tests/retry-state.test.ts`                                                                                       | opus / high     |
| 011 | run-entry-skill             | 008, 010      | `skills/run/SKILL.md`, `skills/run/references/report-template.md`                                                                                                       | sonnet / medium |
| 012 | e2e-verification            | 011           | Verification notes only (no new source) — run against a real throwaway issue in a scratch repo                                                                          | sonnet / medium |
