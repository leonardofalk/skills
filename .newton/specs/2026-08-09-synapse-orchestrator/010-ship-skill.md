---
task: 10
slug: ship-skill
requires: [9]
status: done
model: opus
effort: high
skills: []
files:
  - plugins/synapse/skills/ship/SKILL.md
  - plugins/synapse/scripts/lib/retry-state.ts
  - plugins/synapse/tests/retry-state.test.ts
---

# Task Ten — Ship skill

Read `000-overview.md` first.

This task turns one approved plan directory into a promoted
(non-draft) pull request, non-interactively: task 5's `preflight.ts`
(Decision 14's gate), `newton:plan`/`newton:work` unmodified (Decision
7), `lgtm:review`'s pipeline steps 1-5 reused almost verbatim, task 9's
`self-review.ts` wrapper plus `lgtm`'s `resolve-threads.ts --confirm`,
and this task's `retry-state.ts` deciding promote/retry/escalate per
Decision 15.

**Decision 15 note:** the overview's "loop back into `newton:work`
only" text and diagram edge (`SR -->|verdict fails, retries left|
NW`) name a mechanism this task abandoned while drafting. What's
implemented below — direct executor dispatch via
`references/executor-prompt.md`, never a `newton:work` call or a
`plan-status.ts` write — exists because `status.ts` maps `done` to
`[]`: no legal transition out, at task or plan level. Trust this
file, not the overview's wording, here.

Two deliverables, two treatments, per precedent (tasks 006/008 for
`SKILL.md` files, 007 for `challenger-loop.ts`):
`plugins/synapse/skills/ship/SKILL.md` is prose consumed by an LLM
agent, not a compiler or test runner — one step writes its full
content, no test. `plugins/synapse/scripts/lib/retry-state.ts` is
deterministic, stateful bookkeeping/decision code — a full TDD cycle
(failing test, implementation, passing test) under the repo's 95%/95%
coverage gate.

## Interfaces

### Consumed

- **`plugins/synapse/scripts/self-review.ts`** (task 9's CLI): `node self-review.ts --pr <n> --aggregate <path> --diff <path>`. Exit `0` on success (stdout: `submit-review.ts`'s JSON shape plus `fallbackApplied`); `1` on arg-parsing failure; `2` on an unrecoverable `gh`/subprocess failure. Never call `plugins/lgtm/scripts/submit-review.ts` directly — task 9 wraps it for Decision 13's self-approval fallback.
- **`plugins/newton/skills/work/SKILL.md`**: commits per task, serialized, on a branch already checked out — never creates a branch, pushes, or opens a PR. Its own **`references/executor-prompt.md`** two-slot template is now a dependency too — Pipeline step 6 fills it directly for retry executors, bypassing `newton:work`'s own loop.
- **`plugins/newton/skills/plan/SKILL.md`**: entry gate requires `000-overview.md`'s `status: approved`; own output flips that to `status: ready`. Invoked via an ordinary Skill-tool call, unmodified.

- **`plugins/lgtm/skills/review/SKILL.md`**: steps 1-5 (fetch-pr, resolve-spec, five parallel criterion agents each reading its charter under `plugins/lgtm/skills/review/references/<criterion>.md`, clarification post-pass, aggregate) are reused almost verbatim. Step 6 ("Confirm") is dropped — Synapse runs autonomously, no interactive prompt anywhere in this plan. Step 7 (submit + resolve threads) is replaced: call `self-review.ts`, never `submit-review.ts` directly, still pipe the aggregate JSON into `resolve-threads.ts --confirm` as `lgtm:review`'s own step 7 does — a non-interactive machine-safety guard, not a human prompt.

- **`plugins/lgtm/scripts/lib/types.ts`**: `AggregateOutput.verdict` is `'APPROVE' | 'COMMENT'`; `Finding.criterion` is one of `CRITERIA = ['spec','security','quality','patterns','performance']`. No separate "which criterion failed" field — only whether any `Finding` in `toPost`/`overflow` has `criterion === 'spec'`.

- **`plugins/lgtm/scripts/lib/spec-sources.ts`**: `isSpecPath` matches any path under a `spec`/`specs`/`rfc`/`adr`/`design`/`requirements` segment — Newton's own plan files under `.newton/specs/**` already match, so `resolve-spec.ts` treats a Synapse PR's own plan files as its spec source unmodified.

- **Task 8's contract** (`synapse:brainstorm`): its sole output is one approved plan directory at `.newton/specs/<date>-<slug>/000-overview.md` with `status: approved` — this task's sole input; PR title/body text come from that file's `## Goal` section, never a second input.

### Produced — `plugins/synapse/scripts/lib/retry-state.ts` (pure: no file I/O, no `gh`, no subprocess)

```ts
export const DEFAULT_MAX_RETRY_ATTEMPTS = 2;

export type ReviewOutcome = 'promote' | 'retry' | 'escalate';

export interface RetryFinding {
  criterion: string;
}

export interface RetryAggregate {
  verdict: 'APPROVE' | 'COMMENT';
  unverified: number;
  toPost: RetryFinding[];
  overflow: RetryFinding[];
}

export class RetryTracker {
  constructor(maxAttempts?: number);
  attemptsSoFar(): number;
  recordAttempt(): void;
  decide(aggregate: RetryAggregate): ReviewOutcome;
}
```

`decide` implements Decision 15's exact rule: `failing = verdict ===
'COMMENT' || unverified > 0`. Not failing → `'promote'`. Failing with
any `Finding` in `toPost`/`overflow` having `criterion === 'spec'` →
`'escalate'` immediately, regardless of `attemptsSoFar()` (a `spec`
failure goes to a human, never another automatic pass). Failing, no
`spec` finding, `attemptsSoFar() < maxAttempts` (default
`DEFAULT_MAX_RETRY_ATTEMPTS`, `2`) → `'retry'`; attempts exhausted →
`'escalate'`. `recordAttempt()` increments the counter from `0`.
`RetryTracker` never imports `lgtm`'s types —
`RetryAggregate`/`RetryFinding` are Synapse's own narrow shapes,
matching `review-fallback.ts`'s idiom (task 9). No CLI: consumed like
task 8's `ChallengeTracker` — cited by shape/rule, enacted by the
orchestrating agent's own bookkeeping, never shelled out to.

### Produced — `plugins/synapse/skills/ship/SKILL.md` (task 11's contract)

Invocation: given one plan directory whose `000-overview.md` has
`status: approved` (task 8's sole output), produces exactly one of two
terminal states: a promoted (non-draft) PR, or a draft PR plus a
one-message escalation report. Never merges, never requests changes,
never asks an interactive question mid-run.

## Out of scope

- `synapse:intake` (task 6) and `synapse:brainstorm` (task 8) — already shipped; this task only consumes their output, a plan directory path, never a demand source.
- `synapse:run` (task 11, not yet written) — chains intake → brainstorm → ship; invoked directly with a plan directory here.
- Auto-merge (Non-goals: Auto-merge) and autonomous scheduled triggering (Decision 3) — out of scope for the whole plan.

## Steps

- [ ] **Step 1: Write the failing test for `retry-state.ts`**

  Create `plugins/synapse/tests/retry-state.test.ts` with exactly this
  content:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { RetryTracker, DEFAULT_MAX_RETRY_ATTEMPTS, type RetryAggregate } from '../scripts/lib/retry-state.ts';

  function aggregate(overrides: Partial<RetryAggregate> = {}): RetryAggregate {
    return {
      verdict: 'APPROVE',
      unverified: 0,
      toPost: [],
      overflow: [],
      ...overrides,
    };
  }

  test('DEFAULT_MAX_RETRY_ATTEMPTS is 2', () => {
    assert.equal(DEFAULT_MAX_RETRY_ATTEMPTS, 2);
  });

  test('decide returns promote when not failing', () => {
    const tracker = new RetryTracker();
    assert.equal(tracker.decide(aggregate()), 'promote');
  });

  test('decide escalates immediately on a spec finding in toPost, zero attempts spent', () => {
    const tracker = new RetryTracker();
    const result = tracker.decide(aggregate({ verdict: 'COMMENT', toPost: [{ criterion: 'spec' }] }));
    assert.equal(result, 'escalate');
  });

  test('decide retries when failing on verdict COMMENT, no spec finding, attempts remain', () => {
    const tracker = new RetryTracker();
    const result = tracker.decide(aggregate({ verdict: 'COMMENT', toPost: [{ criterion: 'quality' }] }));
    assert.equal(result, 'retry');
  });

  test('decide retries when failing on unverified > 0, no spec finding, attempts remain', () => {
    const tracker = new RetryTracker();
    const result = tracker.decide(aggregate({ unverified: 2 }));
    assert.equal(result, 'retry');
  });

  test('decide escalates once attemptsSoFar reaches the default max of 2', () => {
    const tracker = new RetryTracker();
    tracker.recordAttempt();
    tracker.recordAttempt();
    assert.equal(tracker.attemptsSoFar(), 2);
    const result = tracker.decide(aggregate({ verdict: 'COMMENT' }));
    assert.equal(result, 'escalate');
  });

  test('recordAttempt increments the counter on each call', () => {
    const tracker = new RetryTracker();
    tracker.recordAttempt();
    tracker.recordAttempt();
    tracker.recordAttempt();
    assert.equal(tracker.attemptsSoFar(), 3);
  });

  test('a custom maxAttempts is honored instead of the default', () => {
    const tracker = new RetryTracker(1);
    assert.equal(tracker.decide(aggregate({ verdict: 'COMMENT' })), 'retry');
    tracker.recordAttempt();
    assert.equal(tracker.attemptsSoFar(), 1);
    assert.equal(tracker.decide(aggregate({ verdict: 'COMMENT' })), 'escalate');
  });
  ```

- [ ] **Step 2: Run the test and confirm it fails**

  Run from the repo root (`/home/leonardo/projects/skills`):

  ```bash
  node --test plugins/synapse/tests/retry-state.test.ts
  ```

  Verified (real output, run against an equivalent standalone harness
  at the same relative depth while drafting this task, exit code `1`):

  ```
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/synapse/scripts/lib/retry-state.ts' imported from '.../plugins/synapse/tests/retry-state.test.ts'
  ...
  ✖ plugins/synapse/tests/retry-state.test.ts (71.214082ms)
  ℹ tests 1
  ℹ pass 0
  ℹ fail 1
  ```

  The whole file fails to load as a single failing test, since
  `retry-state.ts` does not exist yet — same shape as tasks 007/009's
  own Step 2.

- [ ] **Step 3: Implement `plugins/synapse/scripts/lib/retry-state.ts`**

  Write exactly this content:

  ```ts
  export const DEFAULT_MAX_RETRY_ATTEMPTS = 2;

  export type ReviewOutcome = 'promote' | 'retry' | 'escalate';

  export interface RetryFinding {
    criterion: string;
  }

  export interface RetryAggregate {
    verdict: 'APPROVE' | 'COMMENT';
    unverified: number;
    toPost: RetryFinding[];
    overflow: RetryFinding[];
  }

  export class RetryTracker {
    private readonly maxAttempts: number;
    private attempts: number;

    constructor(maxAttempts: number = DEFAULT_MAX_RETRY_ATTEMPTS) {
      this.maxAttempts = maxAttempts;
      this.attempts = 0;
    }

    attemptsSoFar(): number {
      return this.attempts;
    }

    recordAttempt(): void {
      this.attempts += 1;
    }

    decide(aggregate: RetryAggregate): ReviewOutcome {
      const failing = aggregate.verdict === 'COMMENT' || aggregate.unverified > 0;
      if (!failing) return 'promote';
      const hasSpecFinding = [...aggregate.toPost, ...aggregate.overflow].some((f) => f.criterion === 'spec');
      if (hasSpecFinding) return 'escalate';
      return this.attempts < this.maxAttempts ? 'retry' : 'escalate';
    }
  }
  ```

- [ ] **Step 4: Run the tests again and confirm they pass, with the coverage gate**

  Run from the repo root:

  ```bash
  node --test --experimental-test-coverage \
    --test-coverage-include='plugins/synapse/scripts/lib/retry-state.ts' \
    --test-coverage-lines=95 --test-coverage-functions=95 \
    plugins/synapse/tests/retry-state.test.ts
  ```

  Verified (real output, run against an equivalent standalone harness
  at the same relative depth while drafting this task, exit code `0`):

  ```
  ℹ tests 8
  ℹ pass 8
  ℹ fail 0
  ℹ file             | line % | branch % | funcs % | uncovered lines
  ℹ   retry-state.ts | 100.00 |   100.00 |  100.00 |
  ℹ all files        | 100.00 |   100.00 |  100.00 |
  ```

  Do not rely on the repo-root `npm run test` script for this
  verification, for the same reason task 007's Step 4 gives: it runs
  every plugin's suite at once and would not isolate whether this
  task's own files are correct.

- [ ] **Step 5: Write `plugins/synapse/skills/ship/SKILL.md`**

  No test needed — prose for an LLM agent, not code for a compiler or test runner (same treatment as task 006/008's `SKILL.md` files). Write exactly this content:

  ```markdown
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
  ```

- [ ] **Step 6: Hand off files for staging**

  This task's executor does not run git commands. Once Steps 1-5 are
  complete and Step 4's scoped `node --test` run passes with lines and
  functions coverage both ≥ 95% for `plugins/synapse/scripts/lib/retry-state.ts`,
  the orchestrator stages exactly the files listed in this task's
  frontmatter:

  - `plugins/synapse/skills/ship/SKILL.md`
  - `plugins/synapse/scripts/lib/retry-state.ts`
  - `plugins/synapse/tests/retry-state.test.ts`
