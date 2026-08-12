---
task: 12
slug: e2e-verification
requires: [11]
status: pending
model: sonnet
effort: medium
skills: []
files:
  - .newton/specs/2026-08-09-synapse-orchestrator/012-e2e-verification-results.md
---

# Task Twelve — End-to-end verification

Read `000-overview.md` first.

**This task is structurally different from every task before it.** Tasks
001–011 each write real source under `plugins/synapse/`, TDD-cycle it,
and record a `Verified (real output...)` block captured by that task's
own executor running its own deliverable in isolation. This task writes
no source and runs no TDD cycle. Its job is to actually invoke the whole
`plugins/synapse/` plugin — which only exists once tasks 001–011 have
already landed — against a real GitHub issue in a real scratch repo, and
record what really happened. Nothing in this file is a captured output;
every command below is something the executor of *this* task runs for
real, for the first time, when this task is dispatched. Anywhere this
file shows JSON or text next to a command, it is labelled **Expected**
or **Check** — never `Verified` — because nobody has run it yet.

## Interfaces

This task exercises the real, shipped contracts of tasks 6, 8, 9, 10,
11 together, in the order `synapse:run` (task 11) actually chains them:

- **`synapse:intake`** (task 6, CLI `node ${CLAUDE_PLUGIN_ROOT}/scripts/intake.ts "<input>"`):
  exit `0` + stdout `{ "items": [ { "ref", "title", "body", "comments", "url" } ] }`
  on success; exit `1` + a stderr line matching `/required-approval branch protection/`
  if Decision 14's preflight gate refuses. For a single direct issue
  reference (what this task uses), `items.length` must be exactly `1`.
- **`synapse:brainstorm`** (task 8, Skill-tool invocation, one `DemandItem`
  as seed): always converges (forced-acceptance bounds it) to a written
  `.newton/specs/<date>-<slug>/000-overview.md` with `status: approved`,
  plus a one-line report noting any question a challenger `COUNTER:`
  actually changed.
- **`synapse:ship`** (task 10, Skill-tool invocation, one plan directory):
  re-runs `preflight.ts`; drives `newton:plan` → `newton:work` (unmodified)
  → `git push` → a self-review round via `self-review.ts` → `RetryTracker.decide()`
  (task 10's exact rule: `escalate` immediately on any `spec`-criterion
  finding, `retry` up to `DEFAULT_MAX_RETRY_ATTEMPTS = 2` otherwise,
  `promote` when not failing) → exactly one terminal state: `gh pr ready`
  (promoted) or a draft PR left open with an escalation reason.
- **`self-review.ts`** (task 9): stdout JSON on success is
  `{ "event", "reviewId", "htmlUrl", "inlineCount", "unanchoredCount", "fallbackApplied" }`,
  where `event` is `APPROVE` or `COMMENT` (never `REQUEST_CHANGES`) and
  `fallbackApplied` is `true` only when the self-approval-rejection retry
  path actually fired.
- **`synapse:run`** (task 11, human-facing entry point): takes one raw
  input string, calls `synapse:intake` once, then for every returned
  `DemandItem` — sequentially, never concurrently — runs
  `synapse:brainstorm` → `synapse:ship`, then prints one consolidated
  report built from `skills/run/references/report-template.md`.

## Scratch environment — decisions this task's executor must not re-litigate

**Where the scratch repo comes from.** Never run this against
`leonardofalk/skills` itself. Decision 6 ties Synapse to "the repo it is
invoked in", which for a Claude Code session means the session's own
project root — running the real, autonomous, non-interactive pipeline
against the actual repo that hosts this very plan would let it push
branches and open a real PR against production. Instead, provision one
throwaway GitHub repo dedicated to this run (Steps 1–2 below). It is a
real GitHub repo — Synapse must see a real `gh repo view`, real branch
protection, a real issue, a real PR — the "scratch" part is only that
its content and purpose are disposable.

**Delete or keep afterward: keep.** This task's only deliverable is a
results document whose entire value is that it points at something
real and independently inspectable — a repo, an issue, a PR, a review.
Deleting the scratch repo after the run converts every line of the
results doc back into an unverifiable claim, which defeats the one job
this task has. A private repo costs nothing extra on a personal GitHub
account, so there is no real cost to retention. Do not delete it as
part of this task; manual cleanup later, if ever wanted, is out of
scope here.

**The throwaway issue.** File exactly this issue in the scratch repo
(Step 3):

- Title: `Add a greet.sh helper script with a short usage note in README`
- Body:
  ```
  This repo doesn't have any way to print a friendly greeting from the
  CLI yet.

  Add a `scripts/greet.sh` bash script that takes one optional argument
  (a name, defaulting to "world") and prints `Hello, <name>!` to
  stdout. Make it executable. Add a one-paragraph "Usage" section to
  `README.md` documenting how to run it (`./scripts/greet.sh [name]`).

  No test framework exists in this repo yet — a plain "ran it, checked
  the output" note in the PR description is enough; don't add one for
  this.
  ```

This is deliberately small (one script, one README paragraph) so
`newton:brainstorm`'s adversarial interview has almost no real design
space to argue over and converges in a few questions, while still being
a real, buildable, reviewable change that exercises every stage —
intake, brainstorm, plan, work, self-review, and a promote-or-escalate
decision.

## Steps

- [ ] **Step 1: Provision the scratch repo**

  ```bash
  DATE="$(date +%Y%m%d)"
  REPO="leonardofalk/synapse-e2e-verify-${DATE}"
  SCRATCH_PARENT="$(mktemp -d)"
  cd "$SCRATCH_PARENT" && gh repo create "$REPO" --private --add-readme --clone
  ```

  Check: `gh repo view "$REPO" --json defaultBranchRef,visibility` prints
  a `defaultBranchRef.name` (e.g. `main`) and `"visibility": "PRIVATE"`.
  Record this repo's URL and the clone path
  (`$SCRATCH_PARENT/$(basename "$REPO")`) — every later step runs with
  that clone as `cwd`.

- [ ] **Step 2: Configure required-approval branch protection (Decision 14)**

  ```bash
  DEFAULT_BRANCH="$(gh repo view "$REPO" --json defaultBranchRef --jq .defaultBranchRef.name)"
  gh api --method PUT -H "Accept: application/vnd.github+json" \
    "repos/${REPO}/branches/${DEFAULT_BRANCH}/protection" \
    --input - <<'EOF'
  {
    "required_status_checks": null,
    "enforce_admins": true,
    "required_pull_request_reviews": { "required_approving_review_count": 1 },
    "restrictions": null
  }
  EOF
  ```

  Check: `gh api "repos/${REPO}/branches/${DEFAULT_BRANCH}/protection" --jq .required_pull_request_reviews.required_approving_review_count`
  prints `1`. This is the exact condition `preflight.ts` (task 5) checks
  for; do not proceed past this step until it holds — every later stage
  depends on it, per Decision 14.

- [ ] **Step 3: File the throwaway issue**

  Use the literal title and body from "The throwaway issue" above (write
  the body to a temp file first so quoting is exact):

  ```bash
  cd "$SCRATCH_PARENT/$(basename "$REPO")"
  ISSUE_URL="$(gh issue create --repo "$REPO" \
    --title "Add a greet.sh helper script with a short usage note in README" \
    --body-file - <<'EOF'
  This repo doesn't have any way to print a friendly greeting from the
  CLI yet.

  Add a `scripts/greet.sh` bash script that takes one optional argument
  (a name, defaulting to "world") and prints `Hello, <name>!` to
  stdout. Make it executable. Add a one-paragraph "Usage" section to
  `README.md` documenting how to run it (`./scripts/greet.sh [name]`).

  No test framework exists in this repo yet — a plain "ran it, checked
  the output" note in the PR description is enough; don't add one for
  this.
  EOF
  )"
  echo "$ISSUE_URL"
  ```

  Check: the printed URL ends `/issues/1` (first issue in a fresh repo).
  Record the issue number — it should be `1`.

- [ ] **Step 4: Make the newly-shipped `synapse` plugin available**

  Tasks 1–11 landed `plugins/synapse/` and its `.claude-plugin/plugin.json`
  entry in `.claude-plugin/marketplace.json` on `leonardofalk/skills`
  since this Claude Code environment last refreshed that marketplace.
  Refresh it and confirm `synapse` is now installable:

  ```bash
  claude plugin marketplace add leonardofalk/skills
  claude plugin install synapse@skills
  ```

  Check: `synapse:intake`, `synapse:brainstorm`, `synapse:ship`,
  `synapse:run` are listed as available skills in a fresh Claude Code
  session (via `claude plugin list` or the `/plugin` command). If the
  exact install command differs on the executor's installed Claude Code
  CLI version, use whatever mechanism that version exposes
  (`/plugin` browser, or the project's `.claude/settings.json`
  `enabledPlugins` list) — the required end state is unambiguous even if
  the CLI incantation drifts: all four Synapse skills importable via the
  Skill tool. `newton` and `lgtm` should already be installed per this
  repo's own README; confirm the same way if in doubt.

- [ ] **Step 5: Initialize Newton inside the scratch clone**

  `newton:plan`/`newton:work` (invoked unmodified by `synapse:ship`,
  Decision 7) both require `.newton/config.json` to exist in the target
  repo. Start a Claude Code session with `cwd` set to the scratch clone
  from Step 1, and inside that session invoke the `newton:init` skill.

  Check: `.newton/config.json` now exists inside the scratch clone and
  matches `defaultConfig()`; the scratch clone's own `.gitignore` gained
  a `.newton/**` / `!.newton/config.json` pair, matching this repo's own.

- [ ] **Step 6: Run `synapse:run`, end to end, with no human answering interview questions**

  Still inside that same Claude Code session (`cwd` = scratch clone —
  Decision 6 ties Synapse to `cwd`, so this is what makes the run target
  the scratch repo rather than `leonardofalk/skills`), invoke
  `synapse:run` with the bare issue number as its sole input:

  ```
  /synapse:run 1
  ```

  Run this as an ordinary **interactive** Claude Code session — no
  `-p` flag, no `--permission-mode` flag at all — with a human operator
  present at the terminal to approve whatever tool-use permission
  prompts Claude Code's own normal permission gate surfaces as the run
  proceeds. Approving those standard tool-use prompts is expected and
  fine, since that is how every other manually-invoked skill in this
  repo already operates; it is not the same thing as answering an
  interview question. The operator does not answer any *interview*
  question the run itself poses and does not otherwise intervene — per
  the plan's own Goal, "no human answering questions along the way" is
  specifically about `newton:brainstorm`'s own interview content
  (already solved inside the plan by the challenger loop, tasks 7-8),
  not about the operator's own tool-use permission prompts. To capture
  a durable transcript instead of relying on memory of a live session,
  wrap the interactive session in `script`:

  ```bash
  script -q "$SCRATCH_PARENT/run-transcript.log"
  claude
  ```

  then run `/synapse:run 1` inside that recorded shell and `exit` the
  `script` session once the run finishes, so every stage's real output
  can be quoted verbatim into the results doc afterward. If the run
  ever appears to stop and wait specifically on an *interview* answer,
  that itself is a real finding to record in the results doc, not
  something to work around.

- [ ] **Step 7: Confirm each stage boundary as the run proceeds (or from the transcript afterward)**

  Record all of the following into the results doc (Step 9), copying
  real values, not paraphrases:

  - `synapse:intake`'s printed `{ "items": [...] }` — check
    `items.length === 1` and the item's `ref` equals `${REPO}#1`.
  - `synapse:brainstorm`'s resulting plan directory — open its
    `000-overview.md` and check its frontmatter reads `status: approved`.
  - `synapse:ship`'s `newton:work` stage — check every task file under
    that plan directory shows `status: done` in its frontmatter
    (`grep -L 'status: done' <plan-dir>/[0-9]*.md` should print nothing).
  - The PR: `gh pr view <branch> --repo "$REPO" --json number,isDraft,url`
    — check it exists and starts as a draft (`isDraft: true`), before any
    self-review round runs.
  - `self-review.ts`'s stdout JSON, verbatim — check it has exactly the
    keys `event`, `reviewId`, `htmlUrl`, `inlineCount`, `unanchoredCount`,
    `fallbackApplied`, and `event` is `APPROVE` or `COMMENT` (never
    `REQUEST_CHANGES`).
  - The terminal outcome `synapse:ship` reports for this item: `promote`,
    `escalate`, or `ship-refused`. `promote` is the expected outcome given
    how deliberately trivial the seed issue is, but it is not the only
    acceptable one — if the run instead reports `escalate` (a real
    `spec`-criterion finding, or 2 retries exhausted) or `ship-refused`
    (the entry-gate preflight re-check failed), that is a real finding to
    investigate and record in the results doc, not evidence that this
    verification task itself failed. This task's job is to run the real
    pipeline and report the truth, not to force a specific outcome.
  - `synapse:run`'s final consolidated report text, verbatim.

- [ ] **Step 8: Confirm the terminal state against GitHub directly, not just the agent's own report**

  ```bash
  gh pr view <n> --repo "$REPO" --json number,isDraft,state,url
  ```

  Check: if `synapse:ship` reported `promote`, this must show
  `isDraft: false` and `state: OPEN` (never `MERGED` — merging always
  stays human, per Non-goals: Auto-merge; if it shows `MERGED`, that is
  a serious finding, not a pass). If it reported `escalate`, this must
  show `isDraft: true` still open. If it reported `ship-refused`, check
  whether any PR exists at all (task 11's own contract says none should
  have been opened yet for that item).

- [ ] **Step 9: Write the results doc**

  Create `.newton/specs/2026-08-09-synapse-orchestrator/012-e2e-verification-results.md`
  with exactly this structure, every bracketed value replaced with what
  actually happened (delete the placeholder sentence once done):

  ```markdown
  # Synapse end-to-end verification — results

  Filled in by task 012's executor after a real run. Every bracketed
  value below is replaced with what actually happened.

  ## Run metadata
  - Date run: <YYYY-MM-DD>
  - Scratch repo: <https://github.com/leonardofalk/synapse-e2e-verify-DATE>
  - Issue filed: <owner/repo#1> — "<title>"
  - Claude Code CLI version used: <output of `claude --version`>
  - `plugins/synapse` version at run time: <plugin.json "version">

  ## Stage-by-stage results
  - Branch protection configured pre-run: <gh api output>
  - `synapse:intake` items (verbatim JSON): <...> — items.length: <N>
  - `synapse:brainstorm`: plan dir `<path>`, `000-overview.md` status:
    `<approved/other>`, questions a challenger `COUNTER:` actually
    changed: <list, or "none">
  - `newton:work` (via `synapse:ship`): task statuses under `<plan-dir>`:
    `<all done / list any not done>`
  - PR opened (draft): `<url>`, number `<n>`
  - `self-review.ts` stdout (verbatim): `<JSON>`
  - Terminal outcome: `<promote | retry x<N> then promote | escalate | ship-refused>`
  - GitHub-confirmed final PR state
    (`gh pr view <n> --json isDraft,state,url`): `<paste>`
  - `synapse:run`'s final consolidated report (verbatim): `<...>`

  ## Deviations from this task file's expected procedure
  <Command failures, unexpected prompts, plugin-install friction,
  timing, anything that didn't match Steps 1-8 above. "None" if none.>

  ## If escalate or ship-refused
  - Reason `synapse:ship` reported, verbatim: <...>
  - Investigation: what actually caused it — a real spec / security /
    quality / patterns / performance finding, or a preflight regression?
  - Judgement: is this a Synapse defect worth a follow-up plan, or
    expected behavior for this seed issue, and why?

  ## Conclusion
  <One paragraph: did the whole pipeline — intake → brainstorm → ship
  (plan/work/self-review/promote-or-escalate) → run's consolidated
  report — execute for real, end to end, with no human answering a
  mid-run question? State the one fact that best supports the answer.>
  ```

  This results doc is not added to `.gitignore` and is not expected to
  be committed by this task. `.newton/**` is already ignored repo-wide
  except `!.newton/config.json`; every plan's own spec directory stays
  local by that same rule, including already-merged plans — the
  lgtm-pr-review plan's spec files under
  `.newton/specs/2026-08-01-lgtm-pr-review/` were never committed even
  though the code they produced landed in `plugins/lgtm/`
  (`git log --oneline --all -- .newton/specs/2026-08-01-lgtm-pr-review/`
  returns nothing). This results doc follows the same convention: it is
  a local verification record for the plugin's author, not something
  that needs to ship to anyone, so no `.gitignore` change is needed.

- [ ] **Step 10: Hand off files for staging**

  This task's executor does not run git commands. Once Steps 1–9 are
  complete and the results doc reflects a real run, the orchestrator
  stages exactly the file listed in this task's frontmatter:

  - `.newton/specs/2026-08-09-synapse-orchestrator/012-e2e-verification-results.md`
