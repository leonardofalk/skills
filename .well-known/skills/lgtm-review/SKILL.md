---
name: review
description: Use when the user asks to review a GitHub pull request, score a PR, check whether a PR matches its spec, or invokes /lgtm:review — dispatches five parallel criterion agents (spec, security, quality, patterns, performance), takes a deterministic score and verdict from scripts, and submits one atomic GitHub review with inline comments only after the user confirms. Never posts without confirmation and never requests changes.
model: opus
effort: high
allowed-tools: Read, Bash, Agent, AskUserQuestion
metadata:
  author: Leonardo <leonardo.falk@hotmail.com>
  created_at: 2026-08-01
  updated_at: 2026-08-01
---

# LGTM Review

Review one GitHub pull request. Scripts compute, agents judge, you
orchestrate. You never calculate a score, never invent a finding, and
never post anything the user has not confirmed in this turn.

`lgtm` does not replace human review. It takes mechanical checks off
the reviewer's plate and states, in one number, how confident it is
that the change delivers what was specified.

Set `PR` to the pull request number the user gave. Every script below
is rooted at `${CLAUDE_PLUGIN_ROOT}`.

## Entry Gate (refuse loudly if it fails)

`node ${CLAUDE_PLUGIN_ROOT}/scripts/preflight.ts`

Exit 0 → continue. Nonzero → relay stderr verbatim and stop. Never
work around a missing `gh`, a broken auth state, or missing scopes.

## Pipeline

1. **Fetch.**
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/fetch-pr.ts <PR>`
   Keep the JSON. Tell the user immediately how many files were
   excluded (with categories) and which files were truncated —
   excluded files never block approval, truncated files always do.
2. **Resolve the specification.** Write the fetch result to a temp
   file and run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/resolve-spec.ts <path>`. Its
   `sections` are human-authored evidence with provenance in `ref`
   (never code-inferred — decision 9). If `hasSpec` is false, tell
   the user no spec source was found (`notes` explains why) and
   continue — the spec agent judges from the diff alone.
3. **Dispatch five criterion agents in one parallel batch** — spec,
   security, quality, patterns, performance. Each agent's prompt
   contains exactly: the path to its own charter under
   `${CLAUDE_PLUGIN_ROOT}/skills/review/references/<criterion>.md`
   (it reads the charter itself), the `resolve-spec` `sections`
   (plus `hasSpec`/`notes` for the spec agent), the fetch result's
   `files` array (each file carries its own parsed `hunks` — the
   line numbers findings must anchor to) and `diffText`, and the
   `pr` metadata. Each returns one `AgentResult` JSON object and
   nothing else. Never merge two criteria into one agent, never run
   them in sequence.
4. **Clarification post-pass.** Collect `questions[]` from all five
   results. If any exist, ask the user all of them in one batched
   message, then re-dispatch **only** the agents that raised
   questions, with the answers appended to their original prompt.
   Agents that asked nothing are never re-run. Count every question
   the user leaves unanswered — that count feeds `unverifiedCount`
   in step 5, so an unresolved question always blocks approval.
5. **Aggregate.** Compute `unverifiedCount` yourself: the number of
   questions left unanswered in step 4, plus the number of paths in
   the fetch result's `truncated` array from step 1 — excluded files
   never count, only truncated ones do. Write
   `{ "results": [<AgentResult> x5], "existingComments":
   <fetch result's existingComments>, "unverifiedCount": <that sum> }`
   to a temp JSON file and run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/aggregate.ts <path>`. Its
   stdout is the per-criterion breakdown, the total, the verdict,
   the `unverified` count, the comments to post, the overflow list
   and the stale threads to resolve. Copy those numbers; never
   derive them — `unverifiedCount` above is the only aggregate
   input you compute.
6. **Confirm.** Present to the user: total score, per-criterion
   breakdown with weights, verdict, severity counts, how many inline
   comments will be posted, how many overflow into the summary, how
   many stale threads will be resolved, and the excluded/truncated
   disclosure. Then ask explicitly whether to submit. Stop and wait.
7. **Submit on approval only.** Write the aggregate output to a temp
   file (reuse step 5's if still on disk) and run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/submit-review.ts --pr <PR>
   --aggregate <aggregate-path> --diff <diffText-path>` (`diffText`
   is step 1's fetch result, written to its own temp file), then
   pipe the same aggregate JSON into
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/resolve-threads.ts --confirm`.
   Relay the returned `htmlUrl`, `inlineCount` and `unanchoredCount`
   from `submit-review.ts`, and the resolved thread count from
   `resolve-threads.ts`.
8. **On decline**, post nothing and offer the same summary as
   chat-only output. Declining is a normal outcome, not a failure.

## Hard Gates

- Severity, score and verdict come only from `aggregate.ts` stdout.
  You never compute, round, re-weight or "sanity check" them, and you
  never re-grade a finding an agent returned.
- Nothing is posted to GitHub without the user's explicit
  confirmation in this turn, gathered interactively in step 6 before
  either `submit-review.ts` or `resolve-threads.ts` is invoked.
  `resolve-threads.ts`'s `--confirm` flag is an additional guard
  against accidental invocation, never a substitute for asking.
- `REQUEST_CHANGES` is never submitted, at any score, however bad the
  PR. Only `COMMENT` or `APPROVE`, whichever the aggregator returned.
- Criterion agents never call `gh`, never run scripts, never write
  files, never edit code. They read their charter and return JSON.
- Never edit a charter under `references/` to move a score. Charters
  are policy; they are not tuning knobs for a run in progress.
- If `verdict` is `APPROVE` while `unverified` is nonzero, stop and
  report the contradiction instead of posting.
- Never strip or rewrite the machine-authorship disclosure line that
  `submit-review.ts` puts at the top of the review body.
