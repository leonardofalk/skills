---
name: ship
description: Use when an approved Newton plan overview must become a human-mergeable PR, non-interactively — creates the branch and draft PR, drives newton:plan/newton:work unmodified, self-reviews via lgtm's own pipeline, dispatches fix-up executors for matched tasks up to twice, then promotes the PR or escalates to a human.
model: opus
effort: high
allowed-tools: Read, Bash, Agent
metadata:
  author: Leonardo <leonardo.falk@hotmail.com>
  created_at: 2026-08-09
  updated_at: 2026-08-09
---

# Synapse Ship

Turn one approved plan directory into a promoted (non-draft) pull request, or a draft PR plus human escalation. Never merge — always a human action, gated by required-approval branch protection (Decision 14). Never submit `REQUEST_CHANGES` — only `APPROVE` or `COMMENT`, whichever `aggregate.ts` returns.

Set `PLAN_DIR` to the plan directory you were given — its `000-overview.md` must already have `status: approved` (task 8's sole output; your only input, never a second one). Set `LGTM` to `${CLAUDE_PLUGIN_ROOT}/../lgtm` and `NEWTON` to `${CLAUDE_PLUGIN_ROOT}/../newton` — siblings under `plugins/` (Decision 1).

## Entry Gate (refuse loudly if it fails)

`node ${CLAUDE_PLUGIN_ROOT}/scripts/preflight.ts`

Exit 0 → continue. Nonzero → relay stderr verbatim and stop, exactly as `lgtm:review`'s own entry gate runs `preflight.ts` first. `synapse:intake` already ran this same check before brainstorming started; re-check it here rather than assume it still holds.

## Pipeline

1. **Branch and draft PR.** `newton:work` never creates a branch, pushes, or opens a PR (see Hard Gates) — do all three now, before step 3. Read `PLAN_DIR/000-overview.md`'s `## Goal` section; set `BRANCH` to `synapse/<PLAN_DIR-basename>` — unstripped (e.g. `synapse/2026-08-09-synapse-orchestrator`, never `synapse/synapse-orchestrator`) so it stays unique across differently-dated plans. Use the `## Goal` section's first line, trimmed, as the PR title, and write the full `## Goal` text plus a trailing `\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)` line to a temp file for `--body-file`. Then, in order:
   - `git checkout <default-branch> && git pull` (`<default-branch>`
     from `gh repo view --json defaultBranchRef --jq .defaultBranchRef.name`)
   - `git checkout -b $BRANCH`
   - `git push -u origin $BRANCH`
   - `gh pr create --draft --base <default-branch> --head $BRANCH --title "<title>" --body-file <temp-body-path>`
   - `PR=$(gh pr view $BRANCH --json number --jq .number)`
2. **Plan.** Invoke `newton:plan` via the Skill tool, unmodified,
   with `PLAN_DIR` — its entry gate re-checks `status: approved`;
   its output flips the overview to `status: ready`.
3. **Work.** Invoke `newton:work` via the Skill tool, unmodified,
   with `PLAN_DIR`. It commits locally, one commit per task, on the
   branch already checked out in step 1 — never pushes.
4. **Push.** `git push`. Skipping this leaves step 3's commits
   local; the draft PR would show no diff.
5. **Self-review round** (this whole step repeats on `'retry'`, up to `1 + DEFAULT_MAX_RETRY_ATTEMPTS` = 3 rounds total per step 6):
   a. `node $LGTM/scripts/fetch-pr.ts $PR` → write the result to a temp JSON file. Report `excluded` files (never blocks) and `truncated` files (counts toward `unverified` below). Write `diffText` to a second, plain-text temp file for step 5f's `--diff`.
   b. `node $LGTM/scripts/resolve-spec.ts <fetch-pr-json-path>` — Newton's own plan files under `.newton/specs/**` already match its existing spec-directory rule, unmodified.
   c. Dispatch five parallel criterion agents as `lgtm:review`'s own step 3: each reads its charter under `$LGTM/skills/review/references/<criterion>.md` (`spec`, `security`, `quality`, `patterns`, `performance`), plus resolve-spec's `sections`, fetch result's `files`/`diffText`, `pr` metadata. Each returns one `AgentResult`.
   d. Collect every `questions[]` array across the five results — no human to answer them, never fabricate one or re-dispatch to guess. Each counts toward `unverifiedCount` below, as `aggregate.ts` already expects.
   e. Compute `unverifiedCount` = (d)'s unanswered questions plus `truncated.length` from (a). Write `{ results, existingComments, unverifiedCount }` to a temp file and run `node $LGTM/scripts/aggregate.ts <path>`. Keep the parsed `AggregateOutput` — it is `retry-state.ts`'s `RetryAggregate` for step 6.
   f. `node ${CLAUDE_PLUGIN_ROOT}/scripts/self-review.ts --pr $PR --aggregate <aggregate-path> --diff <diff-path>`, then pipe the aggregate JSON into `node $LGTM/scripts/resolve-threads.ts --confirm` — `lgtm:review`'s own step 7, substituting `self-review.ts` for `submit-review.ts` (Decision 12: one identity on both sides of the PR).
6. **Decide.** Apply `retry-state.ts`'s `RetryTracker.decide()` rule (task 10's exact shape) to this round's `AggregateOutput`, tracking `attemptsSoFar` yourself, starting at 0:
   - `promote`: `gh pr ready $PR`. Report the PR URL and stop — the terminal action (Non-goals: Auto-merge).
   - `retry`: increment `attemptsSoFar`. For every `Finding` in `toPost`/`overflow`, find the task(s) under `PLAN_DIR` whose `files:` lists that finding's `path`, then take the transitive closure *forward* over `requires:`: a task requiring a matched task (directly or indirectly) is matched too, since its inputs may have changed — read-only logic over the task files' `requires:` lists, never a call into `plan-status.ts`. A finding matching no task escalates immediately — no task to hand the fix to, no "reset everything, let `newton:work` sort it out" fallback here.

     Per matched task (their own `requires:` order; independents parallel), build an executor prompt from `references/executor-prompt.md`: slot one = the real, unmodified `000-overview.md` body; slot two = that task's file content plus an in-memory-only `## Self-review findings (attempt <n>)` section (never written to disk) listing this round's matched `path:line — message` findings. Dispatch each as a subagent; it follows `executor-prompt.md` verbatim — own `files:` only, never git, `DONE` plus evidence or `FAILED` plus the failing step.

     `FAILED` stops the whole pipeline, escalates to a human with that step, command, output — never retried, remaining matched tasks never attempted. `DONE` is staged and committed by `synapse:ship` itself, never the executor: that task's `files:` only, one commit per task, never `git add -A` or batched (`newton:work`'s "Commit Per Task" discipline). All matched `DONE` and committed → `git push`, back to pipeline step 5.
   - `escalate`: stop. The PR stays a draft. Report `PLAN_DIR`, the
     PR URL, and the reason — a `spec`-criterion finding, or 2
     retries exhausted — for a human. Never loop back into
     `newton:plan` or `newton:brainstorm` (Decision 15).

## Hard Gates

- Never merge, never run `gh pr merge` — always a human action (Non-goals: Auto-merge).
- Never submit `REQUEST_CHANGES` at any score — only `APPROVE` or `COMMENT`, whichever `aggregate.ts` returned.
- Never skip the entry gate, never proceed after a `preflight.ts` refusal.
- Never modify `newton:plan`, `newton:work`, `newton:brainstorm`, or any `lgtm` script/charter to make a round pass (Decision 7).
- Never invoke `lgtm/scripts/submit-review.ts` directly — always through `self-review.ts` (task 9), which owns the self-approval fallback GitHub's HTTP 422 requires (Decision 13).
