---
plan: lgtm-pr-review
created: 2026-08-01
status: done
tasks: 12
hooks:
  after_work:
    - uses: script:.newton/tmp/scripts/lgtm-pr-review/verify.sh
      continue_on_error: false
      check: run "npm run validate" then "npm run test" from the repo root and exit nonzero if either command fails
---

# LGTM — GitHub Pull Request Review Plugin

## Goal

A new marketplace plugin, `plugins/lgtm/`, exposing one skill
(`/lgtm:review`) that reviews a GitHub pull request against five
weighted criteria using parallel subagents, computes a **deterministic**
score from their findings, and submits a single atomic GitHub review
carrying line-anchored inline comments and a `COMMENT` or `APPROVE`
verdict.

The product framing that drives every trade-off below: `lgtm` does not
replace human review. It redirects human attention toward
specification delivery by taking mechanical checks off the reviewer's
plate and by stating, in one number, how confident it is that the
change delivers what was specified.

## Non-goals

- Not a replacement for human review; it advises, it does not gate.
- Never submits `REQUEST_CHANGES` — that verdict blocks merges under a
  human's personal access token.
- No per-repo configuration in v1. Weights, thresholds, exclusion
  globs and the size budget are fixed in the plugin.
- No headless/CI mode. The clarification loop and the pre-post
  confirmation gate are interactive by design.
- GitHub only. No forge abstraction for GitLab/Bitbucket.
- No modification of Newton. `lgtm` shares no state with
  `.newton/specs/` and has no prerequisite plans.

## Decisions

| #   | Decision                                                                                                                                    | Rationale                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | New top-level plugin `plugins/lgtm/`, not a Newton skill                                                                                    | Shares no state with Newton's plan lifecycle; must install independently                           |
| 2   | Verdict ∈ {`COMMENT`, `APPROVE`}                                                                                                            | `REQUEST_CHANGES` blocks merges under a human PAT and reads socially as that human blocking the PR |
| 3   | The verdict is computed by script from findings; no model ever types it                                                                     | Enforced by unit test rather than by prompt compliance                                             |
| 4   | Approve iff `score ≥ 90` ∧ `critical = 0` ∧ `high = 0` ∧ `unverified = 0`                                                                   | Nits must not veto a correct PR; unverifiable work must never be approved                          |
| 5   | Five criteria, weights: spec 55, security 15, quality 12, patterns 10, performance 8                                                        | Spec semantics holds the required majority; ordering matches the reviewer's priorities             |
| 6   | Charters are disjoint; duplicate findings resolved by descending criterion weight                                                           | Prevents one defect producing five deductions and five inline comments                             |
| 7   | `patterns` findings carry `provenance`; `general-practice` is capped at `medium` severity                                                   | Stops model taste being laundered as repository policy                                             |
| 8   | Deductions per criterion from 100: `critical −50`, `high −25`, `medium −8`, `low −1`, floored at 0                                          | Identical findings always yield an identical score; LLM self-scores are uncalibrated and unstable  |
| 9   | Spec sources: spec file changed in the PR, PR body, linked issues, repo-local specs. **Code inference produces hypotheses, never evidence** | A specification derived from the code makes "does the code match the spec" tautologically true     |
| 10  | An unanswered clarification withholds the points it would have verified and sets `unverified`, blocking approval                            | `lgtm` may not approve what it could not verify                                                    |
| 11  | Clarification is a post-pass; only agents that raised questions are re-dispatched                                                           | Review completes unattended; a clarified run costs ≈1.2×, not 2×                                   |
| 12  | Inline comments floor at `medium`, capped at 25, overflow to the summary ordered by severity                                                | A comment wall buries the spec findings the tool exists to surface                                 |
| 13  | Every posted comment carries `<!-- lgtm:v1:<fingerprint> -->`; the fingerprint excludes the line number                                     | Exact dedup on re-runs; survives rebases that shift every line                                     |
| 14  | Re-runs suppress already-posted findings and auto-resolve threads **with no non-`lgtm` replies**                                            | Tidies fixed items without closing a live human conversation                                       |
| 15  | Fixed exclusion globs plus a 120 KB post-exclusion diff cap; excluded files are disclosed, truncated files become `unverified`              | Nothing is skipped invisibly; an over-broad glob must not silently produce an approval             |
| 16  | Every review body opens with a machine-authorship disclosure line                                                                           | Keeps an `APPROVE` submitted under a human PAT honest                                              |
| 17  | Mandatory user confirmation before the review is POSTed                                                                                     | Outward-facing, notifies every subscriber, not fully reversible                                    |

## Findings contract

Single point of coupling for the whole plugin: five agents emit it, the
aggregator scores it, the deduper fingerprints it, the submitter
anchors it against diff hunks. Task 001 owns it and everything else
depends on it.

```ts
type Criterion = "spec" | "security" | "quality" | "patterns" | "performance";
type Severity = "critical" | "high" | "medium" | "low";

interface Finding {
  criterion: Criterion;
  severity: Severity;
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  message: string;
  provenance?:
    | `written-rule:${string}`
    | `repo-precedent:${string}`
    | "general-practice";
}

interface AgentResult {
  criterion: Criterion;
  findings: Finding[];
  questions: { id: string; text: string; blocks: string[] }[];
}
```

`questions[].blocks` lists the finding ids that stay `unverified` until
the question is answered.

## Scoring model

Each criterion starts at 100 and loses points per finding:

| Severity | Deduction |
| -------- | --------- |
| critical | −50       |
| high     | −25       |
| medium   | −8        |
| low      | −1        |

`total = Σ (criterion_score × weight) / 100`, each criterion floored at 0.

Worked behaviour, which is the only way to judge the numbers:

- one `medium` in spec semantics → 95.6 → approves
- three `medium`s in spec semantics → 86.8 → blocked
- ten `low`s in spec semantics → 94.5 → still approves
- any `high` → blocked by rule before arithmetic

So `low` is near-cosmetic by design, `medium` is where the score bites,
and `critical`/`high` are decided by rule rather than by sum.

## Criterion charters

Charters are disjoint. Where two could claim a finding, the
higher-weighted criterion owns it and the others are suppressed by the
deduper.

| Criterion   | W   | Owns                                                                                                                                                                | Does not own                                  |
| ----------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| spec        | 55  | Delivered behaviour vs. specification: contracts, input shape (body/headers/params/query), output shape (body/status/headers), business logic, specified edge cases | Anything not traceable to spec text           |
| security    | 15  | Exploitable weakness: injection, authorization gaps, hardcoded secrets, XSS/CSRF, data leakage through errors                                                       | Style, performance                            |
| quality     | 12  | Structure of the changed code: SOLID, function size, nesting depth, duplication, error handling completeness, naming                                                | Cross-file architecture, performance          |
| patterns    | 10  | Conformance to the reviewed repo's own written rules (`AGENTS.md`, `CLAUDE.md`, `.ai/rules/**`) and in-repo precedent, plus language/framework idiom                | Anything already owned by security or quality |
| performance | 8   | Algorithmic complexity, N+1 queries, I/O inside loops, hot-path allocation                                                                                          | Micro-optimisation without evidence           |

## Diff intake policy

Excluded by fixed glob (machine-generated or vendored only): lockfiles
(`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `npm-shrinkwrap.json`,
`bun.lockb`, `go.sum`, `poetry.lock`, `Pipfile.lock`, `uv.lock`);
vendored trees (`node_modules/`, `vendor/`, `.venv/`, `venv/`,
`site-packages/`); build output (`dist/`, `build/`, `out/`, `.next/`,
`coverage/`, `*.min.js`, `*.min.css`, `*.map`, `*.tsbuildinfo`);
bytecode and caches (`__pycache__/`, `*.pyc`, `.pytest_cache/`,
`.mypy_cache/`, `.ruff_cache/`); generated code (`*.pb.go`,
`zz_generated*.go`, `*_generated.go`, `*_pb2.py`, `*_pb2_grpc.py`,
`*.pb.ts`, `*.gen.ts`, `*.generated.ts`, `generated/`); snapshots
(`__snapshots__/`, `*.snap`); binary media.

Deliberately **not** excluded, each for a reason: `go.mod` /
`package.json` / `pyproject.toml` / `requirements.txt` (dependency
changes are the security agent's highest-value input); `migrations/`
(generated, but encodes schema changes that are spec-relevant);
`*.svg` (script-injection vector); test files (test quality is
chartered to `patterns`).

Hard cap: 120 KB of post-exclusion diff text. Overflow is ordered
spec-referenced paths → non-test source → tests → config/docs, and
whatever is dropped is reported as `unverified`, which blocks approval.
Excluded files are always reported as a count and category list, but do
not block approval.

## Architecture

```mermaid
C4Container
    title lgtm — container view
    Person(dev, "Reviewer", "Runs the skill against a PR")
    System_Boundary(b, "lgtm plugin") {
        Container(skill, "SKILL.md", "Markdown", "Orchestrates; computes nothing")
        Container(charters, "references/", "Markdown", "Five criterion charters and severity rubrics")
        Container(scripts, "scripts/", "TypeScript via node type stripping", "preflight, fetch, resolve-spec, aggregate, submit, resolve-threads")
        Container(agents, "Criterion subagents", "Agent tool", "Five parallel reviewers")
    }
    System_Ext(gh, "GitHub", "REST and GraphQL through the gh CLI")
    Rel(dev, skill, "invokes")
    Rel(skill, scripts, "node <script>.ts")
    Rel(skill, agents, "dispatch: charter + spec + diff")
    Rel(agents, charters, "read")
    Rel(scripts, gh, "gh pr / gh api / gh api graphql")
```

```mermaid
sequenceDiagram
    autonumber
    actor U as Reviewer
    participant S as SKILL orchestrator
    participant P as scripts
    participant G as GitHub
    participant A as Five criterion agents

    U->>S: invoke on a PR
    S->>P: preflight.ts
    P->>G: gh auth status, gh --version
    P-->>S: ok, or fail loudly
    S->>P: fetch-pr.ts
    P->>G: gh pr view --json, gh pr diff --exclude
    P-->>S: metadata, hunks, excluded, truncated
    S->>P: resolve-spec.ts
    P-->>S: spec text with provenance
    S->>A: dispatch five in parallel
    A-->>S: AgentResult with findings and questions
    opt questions raised
        S->>U: batched questions
        U-->>S: answers
        S->>A: re-dispatch only the agents that asked
        A-->>S: revised findings
    end
    S->>P: aggregate.ts
    P->>G: GET pulls comments, read lgtm markers
    P-->>S: score, verdict, toPost, toResolve
    S->>U: summary and verdict, confirm before posting
    U-->>S: approve
    S->>P: submit-review.ts
    P->>G: POST pulls reviews, atomic
    P->>G: graphql resolveReviewThread
```

## Task dependency order

Paths are relative to `plugins/lgtm/` unless rooted at the repository.

| #   | Slug                | Requires                     | Files touched                                                                                                                                                                                        | model / effort  |
| --- | ------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 001 | findings-contract   | —                            | `scripts/lib/types.ts`, `scripts/lib/validate-findings.ts`, `tests/validate-findings.test.ts`                                                                                                        | sonnet / medium |
| 002 | plugin-scaffold     | —                            | `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `package.json`, `README.md`, root `.claude-plugin/marketplace.json`, root `.agents/plugins/marketplace.json`, root `package.json`         | haiku / low     |
| 003 | gh-preflight        | 002                          | `scripts/lib/gh.ts`, `scripts/preflight.ts`, `tests/preflight.test.ts`                                                                                                                               | sonnet / medium |
| 004 | hunk-parser         | 002                          | `scripts/lib/hunks.ts`, `tests/hunks.test.ts`                                                                                                                                                        | sonnet / medium |
| 005 | fetch-pr            | 003, 004                     | `scripts/lib/exclusions.ts`, `scripts/fetch-pr.ts`, `tests/exclusions.test.ts`, `tests/fetch-pr.test.ts`                                                                                             | sonnet / medium |
| 006 | resolve-spec        | 003, 005                     | `scripts/lib/spec-sources.ts`, `scripts/resolve-spec.ts`, `tests/spec-sources.test.ts`                                                                                                               | sonnet / medium |
| 007 | fingerprint-dedupe  | 001, 002                     | `scripts/lib/fingerprint.ts`, `scripts/lib/dedupe.ts`, `tests/dedupe.test.ts`                                                                                                                        | sonnet / medium |
| 008 | score-verdict       | 001, 007                     | `scripts/lib/score.ts`, `scripts/aggregate.ts`, `tests/score.test.ts`, `tests/aggregate.test.ts`                                                                                                     | sonnet / medium |
| 009 | submit-review       | 004, 008                     | `scripts/lib/review-payload.ts`, `scripts/submit-review.ts`, `tests/review-payload.test.ts`                                                                                                          | sonnet / medium |
| 010 | resolve-threads     | 003, 007                     | `scripts/lib/threads.ts`, `scripts/resolve-threads.ts`, `tests/threads.test.ts`                                                                                                                      | sonnet / medium |
| 011 | criterion-charters  | 001                          | `skills/review/references/spec.md`, `skills/review/references/security.md`, `skills/review/references/quality.md`, `skills/review/references/patterns.md`, `skills/review/references/performance.md` | opus / high     |
| 012 | skill-orchestration | 005, 006, 008, 009, 010, 011 | `skills/review/SKILL.md`                                                                                                                                                                             | opus / high     |

Dispatch waves, verified so that no two parallel tasks touch the same
file:

```
W1: 001  002
W2: 003  004  007  011
W3: 005  008  010
W4: 006  009
W5: 012
```

## Entry-state notes for executors

- `gh` is version 2.97.0 and authenticated with scopes
  `admin:public_key, gist, read:org, repo` — enough to submit reviews.
- `gh pr review` cannot post inline comments; its only flags are
  `--approve / --comment / --request-changes / --body / --body-file`.
  Inline review comments require
  `gh api --method POST /repos/{owner}/{repo}/pulls/{n}/reviews` with a
  `comments[]` array. `{owner}` and `{repo}` placeholders are populated
  by `gh` from the current repository.
- `POST /pulls/{n}/reviews` has no upsert: every call creates a new
  review, which is why task 007 exists.
- Thread resolution is GraphQL-only (`resolveReviewThread`), reachable
  through `gh api graphql`.
- The repository root `package.json` currently hard-codes Newton into
  both the test glob (`plugins/newton/tests/*.test.ts`) and the
  coverage include (`plugins/newton/scripts/lib/**`). Task 002 must
  widen both to cover `plugins/lgtm/`, or none of this plugin's tests
  will run and the 95% gate will not apply to it.
- `scripts/validate-marketplaces.ts` appears to discover plugin
  directories by reading `plugins/`; task 002 verifies this rather than
  assuming it.
