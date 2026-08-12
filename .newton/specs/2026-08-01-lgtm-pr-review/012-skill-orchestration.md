---
task: 12
slug: skill-orchestration
requires: [3, 5, 6, 8, 9, 10, 11]
status: done
model: opus
effort: high
files:
  - plugins/lgtm/skills/review/SKILL.md
---

# Task Twelve — Skill Orchestration

Read `000-overview.md` first.

This task writes exactly one file: the orchestrator skill invoked as
`/lgtm:review`. It writes no TypeScript, no charters, no manifests —
every one of those is already delivered by tasks 005, 006, 008, 009,
010 and 011.

## Interfaces

The SKILL.md is a caller. It owns no logic; it owns the order of calls,
the agent dispatch, and the confirmation gate. These are the contracts
it calls against. `${CLAUDE_PLUGIN_ROOT}` resolves to `plugins/lgtm/`.

**`scripts/preflight.ts`** — task 003's own deliverable, invoked
directly by this skill; not reached through 005 (task 005 explicitly
never touches `preflight.ts`, per 003's "preflight-only" note).

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/preflight.ts
```

No argv, no stdin. Exit 0 with a JSON object on stdout
(`{"gh":"<version>","scopes":[...],"repo":"<owner>/<name>"}`) means the
environment is usable. Nonzero exit puts a human-readable reason on
stderr and nothing usable on stdout.

**`scripts/fetch-pr.ts`** — task 005.

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/fetch-pr.ts <pr-number>
```

`<pr-number>` is strictly the bare PR number: `argv[2]` is passed
straight into the `pulls/${prNumber}/comments` REST path, so a URL or
branch name 404s there. No stdin. stdout is one JSON object
(`FetchPrResult`):

```json
{
  "pr": { "number": 0, "title": "", "body": "", "url": "",
          "baseRefName": "", "headRefName": "", "headRefOid": "" },
  "files": [{ "path": "", "oldPath": null, "isBinary": false,
              "hunks": [], "sizeBytes": 0, "status": "" }],
  "diffText": "",
  "excluded": [{ "path": "", "category": "" }],
  "truncated": [""],
  "existingComments": [""]
}
```

`files[]` is each changed file's parsed diff plus its `status`
(`added|modified|deleted|renamed`); every file's own `hunks` (not a
top-level array) carries the line numbers findings must anchor to.
`diffText` is the byte-identical, post-exclusion, post-budget diff —
write it to a temp file whenever a downstream script needs it.
`truncated` is a plain list of paths cut by the diff-byte budget (data,
not failure). `existingComments` is the PR's current review-comment
bodies verbatim — forward it to `aggregate.ts` unparsed (step 5).

**`scripts/resolve-spec.ts`** — task 006.

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/resolve-spec.ts <fetch-pr-json-path>
```

The argument is a file path holding `fetch-pr.ts`'s stdout — no
stdin; write that JSON to a temp file first. Exit 0 with stdout
(`ResolveSpecResult`), also when no spec source exists:

```json
{
  "sections": [{ "kind": "pr-spec-file", "ref": "", "text": "" }],
  "hasSpec": false,
  "notes": [""]
}
```

`kind` is one of `pr-spec-file`, `pr-body`, `linked-issue`,
`repo-local`. Every section is human-authored text with provenance in
`ref` — never code-inferred (decision 9). `hasSpec: false` with an
empty `sections` array is a legitimate outcome, not a failure;
`notes` explains why.

**`scripts/aggregate.ts`** — task 008.

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/aggregate.ts <input-json-path>
```

The argument is a file path — no stdin; write the input JSON there
first. Input (`AggregateInput`):
`{ "results": [<AgentResult> x5], "existingComments":
<fetch-pr.existingComments>, "unverifiedCount": 0 }` — step 5 below
computes `unverifiedCount`. stdout (`AggregateOutput`):

```json
{
  "perCriterion": { "spec": 0, "security": 0, "quality": 0, "patterns": 0, "performance": 0 },
  "total": 0,
  "verdict": "APPROVE",
  "unverified": 0,
  "toPost": [{ "criterion": "spec", "severity": "medium", "path": "", "line": 0, "side": "RIGHT", "message": "" }],
  "overflow": [{ "criterion": "spec", "severity": "medium", "path": "", "line": 0, "side": "RIGHT", "message": "" }],
  "toResolve": ["<fingerprint>"]
}
```

`verdict` is `"APPROVE"` or `"COMMENT"` — never `"REQUEST_CHANGES"`.
`unverified` is a count, not a list — zero means nothing is blocking
approval on verifiability grounds.

**`scripts/submit-review.ts`** — task 009.

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/submit-review.ts --pr <n> --aggregate <path> --diff <path>
```

No stdin and no `--confirm` flag. `--aggregate` is a temp-file path to
008's serialized `AggregateOutput` JSON; `--diff` is a temp-file path
to the fetch result's `diffText`. This script has no confirmation gate
of its own — decision 17's confirmation lives in this SKILL's step 6,
before either this script or `resolve-threads.ts` is ever invoked.
Exit 0 with one JSON line on stdout:
`{"event":"","reviewId":0,"htmlUrl":"","inlineCount":0,"unanchoredCount":0}`.
Exit 1: input/validation failure, nothing posted. Exit 2: `gh` exited
nonzero, stderr passed through.

**`scripts/resolve-threads.ts`** — task 010.

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/resolve-threads.ts --confirm
```

stdin is the verbatim `aggregate.ts` stdout; it reads only `toResolve`.
Without `--confirm` it refuses and exits nonzero. stdout:
`{"resolved":0}`.

**Charters** — task 011, read by agents, never by the orchestrator:
`${CLAUDE_PLUGIN_ROOT}/skills/review/references/spec.md`,
`security.md`, `quality.md`, `patterns.md`, `performance.md`.

## Steps

- [ ] **Step 1: Confirm every dependency is on disk and read its real argv parsing**

  ```bash
  ls plugins/lgtm/scripts/preflight.ts plugins/lgtm/scripts/fetch-pr.ts \
     plugins/lgtm/scripts/resolve-spec.ts plugins/lgtm/scripts/aggregate.ts \
     plugins/lgtm/scripts/submit-review.ts plugins/lgtm/scripts/resolve-threads.ts
  ls plugins/lgtm/skills/review/references/
  ```

  Expected output — the six script paths echoed back, then:

  ```
  patterns.md  performance.md  quality.md  security.md  spec.md
  ```

  Then read the argv and stdin handling at the top of each of the six
  scripts. The delivered script is the source of truth: if its flag
  names or JSON keys differ from the Interfaces section above, write
  the SKILL.md against the script, not against this task file. A
  missing file means a required task did not land — stop and report it
  rather than writing a SKILL.md that calls a script that does not
  exist.

- [ ] **Step 2: Write `plugins/lgtm/skills/review/SKILL.md`**

  Create the file with exactly this content:

  ````markdown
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
  ````

  Nothing in the block above is a placeholder. Write it byte for byte,
  adjusting only where step 1 found a delivered script whose real
  contract differs.

- [ ] **Step 3: Confirm the frontmatter block**

  ```bash
  sed -n '1,12p' plugins/lgtm/skills/review/SKILL.md
  ```

  Expected output — twelve lines opening with `---`, `name: review`,
  the one-line `description:`, then `model: opus`, `effort: high`,
  `allowed-tools: Read, Bash, Agent, AskUserQuestion`, the `metadata:`
  block carrying `author: Leonardo <leonardo.falk@hotmail.com>`,
  `created_at: 2026-08-01`, `updated_at: 2026-08-01`, and the closing
  `---`. Any missing key violates `.ai/rules/code-style.md`.

- [ ] **Step 4: Validate the plugin manifest**

  ```bash
  claude plugin validate --strict plugins/lgtm
  ```

  Expected output, exit 0:

  ```
  Validating plugin manifest: /home/leonardo/projects/skills/plugins/lgtm/.claude-plugin/plugin.json

  ✔ Validation passed
  ```

- [ ] **Step 5: Validate both marketplaces**

  ```bash
  npm run validate
  ```

  Expected output, exit 0:

  ```
  Validating Claude marketplace manifest...
  Validating marketplace manifest: /home/leonardo/projects/skills/.claude-plugin/marketplace.json

  ✔ Validation passed
  Validating Claude plugin: lgtm
  Validating plugin manifest: /home/leonardo/projects/skills/plugins/lgtm/.claude-plugin/plugin.json

  ✔ Validation passed
  Validating Claude plugin: newton
  Validating plugin manifest: /home/leonardo/projects/skills/plugins/newton/.claude-plugin/plugin.json

  ✔ Validation passed
  Validating Codex marketplace manifest...
  All manifests valid.
  ```

  Plugin directories are walked in sorted order, so `lgtm` is
  validated before `newton`.

- [ ] **Step 6: Run the suite**

  ```bash
  npm run test
  ```

  Expected: exit 0, with `# fail 0` in the TAP summary and no coverage
  threshold error. This task adds a Markdown file only — a failure here
  means an earlier task regressed, not this one.

---

## Verification

Both commands from the plan's `after_work` guard rail, in order, from
the repository root:

```bash
npm run validate && npm run test
```

Expected: `All manifests valid.` from the first, `# fail 0` from the
second, and exit 0 overall.

Then confirm the skill is the only file this task touched:

```bash
git status --porcelain
```

Expected output, exactly one line plus the plan file the orchestrator
stages separately:

```
?? plugins/lgtm/skills/review/SKILL.md
```

If any other path appears, this task overreached — revert it. Task 012
writes one Markdown file and nothing else.
