---
plan: lgtm-review-automation
created: 2026-08-20
status: in_progress
tasks: 8
hooks:
  after_work:
    - uses: script:.newton/tmp/scripts/lgtm-review-automation/verify.sh
      continue_on_error: false
      check: run "npm run validate" then "npm test" from the repository root and exit nonzero if either command fails
---

# LGTM Review Automation and Localization

## Goal

Evolve `plugins/lgtm/` so the same pull-request review pipeline serves
interactive reviewers and fully automated workflows. The skill must keep its
deterministic scoring model while adding strict invocation flags, localized
feedback, exact pre-publication previews, all-severity inline comments,
concise review summaries, and idempotent GitHub publication with explicit
partial-failure reporting.

The user-facing default is Brazilian Portuguese. English and Argentine
Spanish are opt-in because the reviewing team may collaborate with teams that
use either language.

## Current state

The existing plugin already fetches a GitHub PR, resolves human-authored
specification evidence, dispatches five criterion agents, computes score and
verdict in scripts, deduplicates findings, publishes one atomic review, and
resolves stale LGTM threads. Its current contract is interactive-only,
English-only, limits inline comments to `medium` or higher with a cap of 25,
and routes overflow or unanchored findings into a verbose review body.

This plan changes that publication contract without changing the five
criteria, their weights, scoring deductions, or verdict thresholds.

## Non-goals

- No new review criteria, criterion weights, deductions, or verdict rules.
- No `REQUEST_CHANGES`; verdicts remain `COMMENT` or `APPROVE`.
- No locales beyond `pt-BR`, `en-US`, and `es-AR`.
- No translation or deduplication across locales.
- No repository-specific LGTM configuration.
- No integration dedicated to a particular CI provider.
- No relocation of an unanchorable finding to a nearby line.
- No new runtime or development dependency.
- No modification of Newton or another plugin.
- No implementation or task-level executable procedure in this overview.

## Decisions

| # | Decision | Rationale |
|---|---|---|
| 1 | The invocation contract is `/lgtm:review <PR> [--auto] [--locale=pt-BR\|en-US\|es-AR]`. Flags may appear in any order but at most once. Unknown, duplicate, or invalid arguments fail before preflight. | Automated callers need a deterministic boundary rather than natural-language flag interpretation. |
| 2 | `pt-BR` is the default; `en-US` and `es-AR` are explicit alternatives. | The primary reviewing team is Brazilian but collaborates with English- and Spanish-speaking teams. |
| 3 | Locale controls inline messages, summaries, previews, reports, and safe operational text. Badge labels and internal identifiers remain in English. | Feedback should match the reviewing team while machine contracts remain stable. |
| 4 | In interactive mode, agent clarifications remain enabled. After aggregation, the skill shows an exact preview of every planned mutation and requires explicit confirmation. | Reviewers must see exactly what will be published before authorizing outward-facing mutations. |
| 5 | `{{MAIN_SUMMARY_URL}}` is the only runtime placeholder permitted in an interactive preview. | The file-level summary URL does not exist until GitHub creates the comment after confirmation. |
| 6 | `--auto` is explicit authorization for a fully non-interactive run: no clarification questions and no publication confirmation. Every unanswered agent question contributes to `unverified`, which prevents `APPROVE`, but the resulting `COMMENT` review is still published. | Automated workflows cannot pause for user input, but lack of evidence must continue to block approval. |
| 7 | Every surviving finding at `critical`, `high`, `medium`, or `low` is selected for inline publication. The plugin imposes no count cap. | The PR should carry every piece of feedback rather than hide low-severity findings or overflow in the summary. |
| 8 | A finding that cannot be anchored exactly is never relocated. Its full badge, location, localized message, marker, and failure reason appear in the main summary while all other findings continue inline. | An approximate anchor is misleading, while one invalid anchor should not suppress valid feedback. |
| 9 | Inline comments open with a fixed Shields badge: criterion as `label`, severity as message, `for-the-badge` style, and `critical/red`, `high/orange`, `medium/yellow`, or `low/blue`. | A script-owned visual title makes type and severity immediately scannable without relying on model formatting. |
| 10 | The main summary contains verdict, total score, per-criterion scores, severity counts, and the unverified count. Optional sections appear only for pre-publication errors and findings that could not be posted inline. | The review remains auditable without repeating explanatory boilerplate. |
| 11 | The machine-authorship disclosure and the sentence “lgtm does not approve what it could not verify” are removed. | They add noise without changing the deterministic score or verdict. |
| 12 | The preferred main summary is a standalone file-level review comment on the first eligible changed file. The atomic review body contains only a link to it. | File-level review comments support replies, so later operational errors can stay attached to the summary conversation. |
| 13 | File-level comments are a separate GitHub mutation because the create-review endpoint's `comments[]` schema does not accept `subject_type: file`. The findings remain atomic with each other in the subsequent review. | The official GitHub schema rules out a fully atomic file-level summary plus inline review. |
| 14 | If the file-level summary cannot be created or no eligible file exists, the full summary and safe error move into the atomic review body and publication continues. Later failures are then reported only to the caller. | Automated execution must not fail solely because the preferred summary representation is unavailable. |
| 15 | When a file-level summary exists, post-review operational failures are replies to that comment. A safe reply contains only a stable stage/code and localized explanation; raw stderr, stack traces, tokens, and internal details never enter the PR. | Operational context remains discoverable without creating unrelated top-level comments or leaking sensitive data. |
| 16 | Interactive output is an exact rendered preview of the summary and every comment, including destination, path, line, criterion, and severity. | A count-only report is insufficient for informed publication approval. |
| 17 | Automated output contains a localized human-readable report followed by one deterministic JSON line. | Logs remain readable while workflow consumers receive a stable machine contract. |
| 18 | Finding markers move to a locale-aware v2 identity. A rerun in the same locale suppresses an already-posted finding; a different locale may publish it again. | The user explicitly does not require cross-language deduplication. |
| 19 | Each publication run has an identity derived from PR, head SHA, locale, and the aggregate publication-plan hash. Summary, review, and error markers allow retries to reconcile GitHub state and resume only absent steps. | A network failure after a successful mutation must not duplicate reviews or comments. |
| 20 | No mutation is retried blindly. A resumed run first fetches and reconciles markers. | GitHub mutation endpoints do not provide a shared idempotency-key contract. |
| 21 | Rendering accepts validated plain text plus code spans for finding messages and rejects raw HTML, images, and user mentions. Structural values use allowlists and context-aware Markdown/URL escaping. | PR content is untrusted input and must not turn agent output into active markup, unwanted mentions, or arbitrary badge URLs. |
| 22 | Implementation uses standard Newton executors. Tasks that render untrusted content or mutate GitHub require `meli-security-expert`; mechanical work uses an intermediate model and complex publication/orchestration uses a frontier model. | Cost follows risk and ambiguity instead of applying the most expensive executor uniformly. |

## Invocation and locale contract

The invocation parser returns one immutable value:

```text
InvocationOptions {
  pr: positive integer
  auto: boolean = false
  locale: "pt-BR" | "en-US" | "es-AR" = "pt-BR"
}
```

Validation precedes `preflight.ts`, GitHub reads, agent dispatch, temporary
artifacts, and every mutation. The parser accepts only the documented
equals-form locale flag; `--locale en-US`, repeated flags, and free-form
arguments are invalid.

Templates cover all script-owned text in the three locales. Criterion agents
receive the selected locale as part of their prompt and return localized
finding messages. Badge labels remain the fixed criterion and severity enum
values.

## Review modes

### Interactive

The existing clarification post-pass remains. Only agents that ask questions
are redispatched after answers. The publication planner then renders the
summary, inline comments, non-inline disclosures, mutation order, and exact
Markdown preview from one immutable plan. No GitHub mutation occurs until the
user confirms that preview in the same turn.

If runtime state forces the documented file-level-summary fallback, the
publisher reports the deviation and safe failure details. It never silently
changes a finding's message, severity, destination, or anchor after approval.

### Automated

`--auto` skips the clarification and confirmation phases. Questions remain
unanswered, are counted as `unverified`, and are retained in the human report
and JSON output; the PR summary shows only their count. The aggregate script
continues to own score and verdict. A nonzero unverified count must yield
`COMMENT`; an `APPROVE` contradiction stops before mutation.

## Comment rendering

An inline comment has three script-owned regions:

```markdown
![security critical](https://img.shields.io/badge/critical-red?style=for-the-badge&label=security)

<localized validated finding message>

<!-- lgtm:v2:pt-BR:<fingerprint> -->
```

The renderer, not an agent, selects the badge URL. Criterion and severity are
closed enums, and rendered dynamic values are validated and escaped for their
Markdown or URL position. Finding messages preserve code spans but cannot
introduce HTML, images, or GitHub mentions.

The main summary contains:

- total score and `COMMENT` or `APPROVE` verdict;
- the deterministic score for each criterion;
- counts for `critical`, `high`, `medium`, and `low`;
- the `unverified` count;
- only when present, full unanchored findings and safe pre-publication errors.

The prior general disclaimer and explanatory unverified sentence do not
appear. When the main summary is file-level, the atomic review body contains
only a localized link whose preview uses `{{MAIN_SUMMARY_URL}}` until the
publisher substitutes the created comment URL.

## Publication architecture

```mermaid
C4Container
    title LGTM automated and interactive review
    Person(caller, "Caller", "Reviewer or automated workflow")
    System_Ext(github, "GitHub", "Pull requests, reviews, comments, and threads")
    System_Boundary(lgtm, "LGTM plugin") {
        Container(skill, "Review skill", "Markdown", "Coordinates agents and review modes")
        Container(parser, "Invocation parser", "TypeScript", "Validates PR, auto, and locale")
        Container(agents, "Criterion agents", "Agent runtime", "Return localized structured findings")
        Container(aggregate, "Aggregator", "TypeScript", "Owns score, verdict, selection, and dedupe")
        Container(planner, "Publication planner", "TypeScript", "Builds immutable previews and payloads")
        Container(publisher, "Publication coordinator", "TypeScript", "Reconciles and mutates GitHub")
    }
    Rel(caller, skill, "Invokes")
    Rel(skill, parser, "Validates arguments")
    Rel(skill, agents, "Dispatches five in parallel")
    Rel(skill, aggregate, "Aggregates AgentResult objects")
    Rel(aggregate, planner, "Supplies deterministic aggregate")
    Rel(skill, publisher, "Publishes approved or automatic plan")
    Rel(publisher, github, "Reads markers and performs mutations")
```

```mermaid
sequenceDiagram
    autonumber
    actor C as Caller
    participant S as Skill
    participant A as Five agents
    participant P as Deterministic scripts
    participant G as GitHub

    C->>S: review PR with strict flags
    S->>P: parse invocation, preflight, fetch, resolve spec
    S->>A: parallel review with selected locale
    A-->>S: AgentResult x5
    alt interactive and questions exist
        S->>C: batched clarification questions
        C-->>S: answers
        S->>A: redispatch only questioning agents
    else auto
        S->>S: count every question as unverified
    end
    S->>P: aggregate and build immutable publication plan
    alt interactive
        S->>C: exact preview with MAIN_SUMMARY_URL placeholder
        C-->>S: confirmation
    end
    S->>P: reconcile run markers
    P->>G: create or reuse file-level summary
    alt file-level summary exists
        P->>G: post atomic findings review with summary link
    else summary fallback
        P->>G: post atomic findings review with full summary body
    end
    P->>G: resolve eligible stale threads
    opt later operation failed and summary is replyable
        P->>G: post deduplicated safe error reply
    end
    P-->>S: localized report and deterministic JSON
    S-->>C: final output
```

## Publication state and idempotency

The run fingerprint covers the PR number, current head SHA, selected locale,
and a hash of the immutable publication plan. It is distinct from a finding
fingerprint: the former identifies one intended publication run, while the
latter identifies one localized finding across same-locale reruns and rebases.

```mermaid
stateDiagram-v2
    [*] --> Planned
    Planned --> SummaryCreated
    Planned --> SummaryFallback: file-level unavailable
    SummaryCreated --> ReviewPublished
    SummaryFallback --> ReviewPublished
    ReviewPublished --> ThreadsResolved
    ThreadsResolved --> Completed
    SummaryCreated --> Partial: review failed
    ReviewPublished --> Partial: thread operation failed
    Planned --> Failed: failure before mutation
```

The publisher checks markers before every mutation:

- `<!-- lgtm:summary:v2:<run-fingerprint> -->`
- `<!-- lgtm:review:v2:<run-fingerprint> -->`
- `<!-- lgtm:error:v2:<run-fingerprint>:<stable-code> -->`

An existing summary is reused with its URL, an existing review is not posted
again, and an existing error reply is not duplicated. Thread resolution is
recomputed from current GitHub state. Blind mutation retries are forbidden.

Final status is:

| Status | Meaning |
|---|---|
| `completed` | The intended review and all eligible follow-up operations completed. |
| `partial` | At least one mutation succeeded and a later required operation failed. |
| `failed` | The run stopped before any successful GitHub mutation. |

## Output contracts

Interactive preview and actual payloads come from the same publication-plan
object. The preview exposes every planned comment's rendered Markdown,
criterion, severity, path, line, side, and destination (`inline` or `summary`),
plus the planned thread resolutions. Only the future summary URL is symbolic.

Both modes finish with a localized report. `--auto` additionally guarantees
that its final nonempty output line is JSON with stable keys for:

- status, locale, score, verdict, and run fingerprint;
- summary and review URLs when created;
- inline, unanchored, unverified, and severity counts;
- resolved-thread count;
- unanswered questions and comments not published;
- safe structured errors.

No raw `gh` stderr, exception, stack trace, credential, token, or unvalidated
PR content is copied into the PR or the machine-readable output.

## Verification strategy

The repository's Node test runner and coverage gate remain authoritative.
Unit tests cover strict parsing, locale templates, badge rendering, aggregate
selection, locale-aware fingerprints, anchor routing, preview equality,
sanitization, run identity, and marker reconciliation. Integration tests use
an injected GitHub runner to cover operation ordering, file-level fallback,
atomic-review failure, safe replies, thread-resolution failure, and recovery
without duplicate mutations. End-to-end fixtures cover both modes across all
three locales without performing live GitHub writes.

The blocking `after_work` hook runs repository validation and the full test
suite, including the minimum 95% line and function coverage gate.

## Task dependency order

Paths are relative to `plugins/lgtm/` unless rooted at the repository.

| # | Slug | Requires | Files touched | Executor hints |
|---|---|---|---|---|
| 001 | invocation-contract | — | `scripts/lib/invocation.ts`, `tests/invocation.test.ts` | intermediate model, medium effort |
| 002 | aggregate-all-findings | 001 | `scripts/aggregate.ts`, `scripts/lib/fingerprint.ts`, `scripts/lib/dedupe.ts`, `scripts/lib/types.ts`, `tests/aggregate.test.ts`, `tests/dedupe.test.ts` | intermediate model, medium effort |
| 003 | localized-publication-plan | 001, 002 | `scripts/lib/locales.ts`, `scripts/lib/publication-plan.ts`, `scripts/lib/review-payload.ts`, `tests/locales.test.ts`, `tests/publication-plan.test.ts`, `tests/review-payload.test.ts` | intermediate model, high effort; requires `meli-security-expert` |
| 004 | github-publication-state | 003 | `scripts/lib/publication-state.ts`, `scripts/lib/gh.ts`, `tests/publication-state.test.ts` | frontier model, high effort; requires `meli-security-expert` |
| 005 | thread-resolution-safety | 002, 004 | `scripts/resolve-threads.ts`, `scripts/lib/threads.ts`, `tests/threads.test.ts` | frontier model, high effort; requires `meli-security-expert` |
| 006 | publisher-orchestration | 003, 004, 005 | `scripts/submit-review.ts`, `tests/review-payload.test.ts`, `tests/publication-flow.test.ts` | frontier model, high effort; requires `meli-security-expert` |
| 007 | skill-contract-and-docs | 001, 002, 003, 004, 005, 006 | `skills/review/SKILL.md`, `README.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `plugin.yaml`, root marketplace manifests | frontier model, high effort |
| 008 | end-to-end-verification | 007 | `tests/review-flow.test.ts` | intermediate model, high effort |

```mermaid
flowchart LR
    T1[001 invocation contract] --> T2[002 aggregate all findings]
    T1 --> T3[003 localized publication plan]
    T2 --> T3
    T3 --> T4[004 GitHub publication state]
    T2 --> T5[005 thread resolution safety]
    T4 --> T5
    T3 --> T6[006 publisher orchestration]
    T4 --> T6
    T5 --> T6
    T1 --> T7[007 skill contract and docs]
    T2 --> T7
    T3 --> T7
    T4 --> T7
    T5 --> T7
    T6 --> T7
    T7 --> T8[008 end-to-end verification]
```

No prerequisite plan gates `newton:work`; the checked-in LGTM implementation
is the source of truth for entry state.
