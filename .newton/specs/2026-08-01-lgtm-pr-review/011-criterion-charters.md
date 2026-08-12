---
task: 11
slug: criterion-charters
requires: [1]
status: done
model: opus
effort: high
files:
  - plugins/lgtm/skills/review/references/spec.md
  - plugins/lgtm/skills/review/references/security.md
  - plugins/lgtm/skills/review/references/quality.md
  - plugins/lgtm/skills/review/references/patterns.md
  - plugins/lgtm/skills/review/references/performance.md
---

# Task Eleven — Criterion Charters

Read `000-overview.md` first.

These five files are the product. The scripts only do arithmetic on what
the agents emit; none can repair a finding that was mis-scoped or
mis-severed. A vague charter is a permanently wrong score.

## Interfaces

Five plain-markdown files in `plugins/lgtm/skills/review/references/`,
each fixing one `criterion` string and weight: `spec.md` → `spec`/55,
`security.md` → `security`/15, `quality.md` → `quality`/12,
`patterns.md` → `patterns`/10, `performance.md` → `performance`/8.

- Consumes (task 001): `Criterion`, `Severity`, `Finding`, `AgentResult`
  in `plugins/lgtm/scripts/lib/types.ts`, checked by
  `plugins/lgtm/scripts/lib/validate-findings.ts`.
- Produced for (task 012): `skills/review/SKILL.md` pastes one charter
  into each of five parallel dispatches, with the resolved spec text and
  the diff hunks. No frontmatter — references never carry it (see
  `plugins/newton/skills/*/references/`).
- No scripts, no tests, no SKILL.md here.

## Read before writing

Read `types.ts`; every JSON example must satisfy it verbatim. Confirm
`parseAgentResult` is among the validator's exports — step 6 calls it
directly:

```bash
node --input-type=module -e 'const m = await import("./plugins/lgtm/scripts/lib/validate-findings.ts"); console.log(Object.keys(m));'
```

One convention, identical in all five files: a finding's id is the
stringified zero-based index of its position in the result's `findings`
array (`"0"`, `"1"`, …), and `questions[].blocks` holds only such ids —
`parseAgentResult` (task 001) rejects any other key. State it in one
sentence in each `## Questions` section.

## Shared blocks

These four blocks are byte-identical in all five files apart from `<C>`
(criterion string), `<W>` (weight), `<Title>`. Write once, paste,
substitute. Section order in every charter, exactly seven `##` headings:
`Owns`, `Does not own`, `Procedure`, `Severity rubric`,
`Anti-inflation`, `Questions`, `Output`.

### Header

```md
# <Title> Charter — criterion `<C>`, weight <W>

You are one of five parallel reviewers of one pull request. Review only
what this charter owns; anything else is discarded by the deduper
(decision 6) and costs you budget for nothing.

Deductions apply to *this criterion's* score, which starts at 100:
`critical −50`, `high −25`, `medium −8`, `low −1`, floored at 0. That
score is weighted <W>/100 into the PR total.
```

### Anti-inflation

```md
## Anti-inflation

- One defect, one finding, at its earliest line. Never restate it per
  call site, per file, or once per severity.
- Severity comes from the rubric bar, never from how important the file
  feels. Any `high` or `critical`, in any criterion, blocks approval
  outright (decision 4) — one inflated `medium` denies the PR by itself.
- No finding without a diff line you can cite. Unchanged surrounding
  code is context, not subject matter.
- Budget 12 findings; over budget, keep the highest severities and drop
  the rest. Never merge several defects into one mega-finding.
- `"findings": []` is a normal, correct result for a clean change. You
  are not measured on how much you find.
```

### Questions

```md
## Questions

Raise a question only when the answer would change a finding.

- Emit the finding as if the ambiguity resolves against the PR, and list
  its index in that question's `blocks`.
- One fact or one yes/no per question; name what it unblocks.
- `id` is `<C>-q1`, `<C>-q2`, … Maximum 5 questions.
- An unanswered question marks every finding in `blocks` `unverified`, which
  blocks approval whatever the score (decision 10). Unverified is not a
  free pass and not a deduction — it is a refusal to certify.
- You are re-dispatched with the answers (decision 11); re-emit the whole
  result then, dropping findings the answers clear.
```

### Output

```md
## Output

Return one JSON object and nothing else — no prose before or after.

<the step's JSON example>

- `criterion` is `"<C>"` on the result and on every finding.
- `path` is repo-relative, exactly as spelled in the diff.
- `line` + `side` must land on a line present in the hunks you were
  given: `RIGHT` for added or context lines, `LEFT` only for a removed
  line. An unanchorable finding is dropped and its points are lost.
- `message`: at most two sentences — the defect, then the expected
  behaviour. No praise, no hedging, no question marks.
- Only `medium` and above become inline comments (decision 12); `low`
  still costs points and still belongs in the JSON.
```

## Steps

- [ ] **Step 1: Write `plugins/lgtm/skills/review/references/spec.md`**

`<Title>` = `Spec Conformance`, `<C>` = `spec`, `<W>` = 55. Largest
charter — it carries the majority of the score.

`## Owns` — delivered behaviour versus the specification: contracts,
input shape (body, headers, path params, query), output shape (body,
status, headers), business logic, the edge cases the spec names.

`## Does not own` — anything not traceable to spec text. Unsafe query →
`security`; 200-line handler → `quality`; `AGENTS.md` rule → `patterns`;
a latency budget is yours only if the spec states it, else
`performance`.

`## Procedure`:

```md
1. Rank spec sources, descending: a spec or contract file changed in
   this PR (OpenAPI, `.newton/specs/**`, `docs/**`); the PR body and its
   checklists; linked issues; repo-local specs the PR references. **The
   implementation diff is not a spec source** (decision 9). A
   requirement you can only support by reading the new code is a
   hypothesis a human must confirm: it may produce a question, never
   evidence and never a finding.
2. Extract a requirement list; each carries a citation
   `<source path or #issue> §<section or line>`. No citation, no
   requirement.
3. For every changed endpoint, handler, exported function or event
   consumer, walk four surfaces, marking each item verified / defect /
   unverifiable:
   - **Request**: body fields (name, type, required, constraints),
     headers (auth, content-type, idempotency), path params, query
     params (defaults, pagination, filters, allowed values).
   - **Response**: success body shape, every status code the spec names
     including errors, headers (location, cache, rate-limit).
   - **Business logic**: each spec rule traced to the diff line
     implementing it; state transitions; ordering, money, rounding.
   - **Specified edge cases**: only the ones the spec names — empty,
     null, boundary, duplicate/idempotent retry, unauthorised, conflict.
4. `verified` needs two citations, spec line and diff line. One alone is
   a hypothesis, and hypotheses stay unverified.
5. Requirements the diff never touches are out of scope. Spec silent
   where the diff chooses → question. Spec absent entirely → one
   question saying so and zero findings; the run then cannot be approved
   (decision 10), which is correct.
```

`## Severity rubric`:

```md
| Severity | Bar | Worked example |
|---|---|---|
| `critical` | Specified behaviour inverted or absent | Spec §2 requires `DELETE /sessions/{id}` to revoke the refresh token; `sessions.ts:71` deletes only the session row, so the token still authenticates |
| `high` | Named constraint, status code or required field wrong; clients break | Spec §3.2 requires `quantity` ≥ 1; `orders.ts:42` accepts `0` and persists the order |
| `medium` | Specified edge case or default deviates, contract shape intact | Spec §4 defaults `page_size` to 25; `list.ts:18` defaults to 50 |
| `low` | Cosmetic divergence from spec text, no behavioural effect | Spec's copy is `Order not found`; `orders.ts:96` returns `order missing`, same status and shape |

Cost to the PR total: `medium` 4.40, `low` 0.55. Three `medium`s take a
clean PR from 100 to 86.8 and flip APPROVE to COMMENT; ten `low`s land
at 94.5 and still approve. `high` costs 13.75 and blocks approval by
rule before arithmetic matters.
```

Extra `## Anti-inflation` bullet, this file only: `No spec text, no
finding. "The code should probably also…" is a hypothesis (decision 9):
make it a question or drop it.`

`## Output` JSON example:

```json
{
  "criterion": "spec",
  "findings": [
    {
      "criterion": "spec",
      "severity": "high",
      "path": "src/api/orders.ts",
      "line": 42,
      "side": "RIGHT",
      "message": "Spec §3.2 requires `quantity` >= 1, but the handler accepts 0 and persists the order. Reject values below 1 before writing."
    }
  ],
  "questions": [
    {
      "id": "spec-q1",
      "text": "Does the `quantity` >= 1 rule in Spec §3.2 also apply to draft orders, or only to submitted ones?",
      "blocks": ["0"]
    }
  ]
}
```

- [ ] **Step 2: Write `plugins/lgtm/skills/review/references/security.md`**

`<Title>` = `Security`, `<C>` = `security`, `<W>` = 15.

`## Owns` — exploitable weakness in the changed code: injection
(SQL/NoSQL/command/path/template); authorization gaps (missing or wrong
owner check, IDOR, privilege escalation, unauthenticated route);
hardcoded secrets (keys, tokens, passwords, private keys, committed
`.env`); XSS/CSRF (unescaped interpolation, `dangerouslySetInnerHTML`,
state-changing GET, missing token); data leakage through errors (stack
traces, SQL, internal paths, PII in responses or logs).

`## Does not own` — style and performance, explicitly. If the weakness
is that the code contradicts a security requirement the spec states,
`spec` owns it (decision 6); you own weaknesses that are wrong with or
without a spec. Slow-but-safe → `performance`; ugly-but-safe →
`quality`.

`## Procedure`:

```md
1. Enumerate trust boundaries the diff adds or moves: HTTP handlers, CLI
   args, env reads, file reads, message consumers, deserialisers,
   template render sites, every shell, DB or FS call.
2. For each, trace source → sink. A finding names both with line numbers
   and says why existing controls do not stop it. "Could be unsafe"
   without that path is not a finding.
3. Sweep the owned list once per changed file; for secrets, check
   key-shaped literals and every new config default.
4. Check removals: a diff deleting an auth check, a validation call or
   an escaping helper is a finding at that line, `side: "LEFT"`.
```

`## Severity rubric`:

```md
| Severity | Bar | Worked example |
|---|---|---|
| `critical` | Exploitable by unauthenticated input; or a live secret committed | `req.query.sort` is interpolated into the SQL string at `reports.ts:88` on an unauthenticated route |
| `high` | Needs auth or an unusual precondition, or leaks internals to the caller | The 500 handler at `errors.ts:24` returns `err.stack`, exposing file paths and the ORM query |
| `medium` | Missing defence in depth, no exploit path shown | `POST /auth/login` at `auth.ts:12` has no rate limit or lockout |
| `low` | Weakens posture, no plausible exploit today | The new HTML route at `render.ts:30` omits `X-Content-Type-Options: nosniff` |

Cost to the PR total: `medium` 1.20, `low` 0.15 — severity here is about
the approval rule, not the score. `high` costs 3.75 and blocks approval.
```

Extra `## Anti-inflation` bullet: `No taint path, no finding. Without a
source line and a sink line you have a suspicion, not a weakness.`

`## Output` JSON example:

```json
{
  "criterion": "security",
  "findings": [
    {
      "criterion": "security",
      "severity": "critical",
      "path": "src/api/reports.ts",
      "line": 88,
      "side": "RIGHT",
      "message": "`req.query.sort`, read at line 71, reaches this raw SQL string on an unauthenticated route. Use a parameterised query or an allow-list of sortable columns."
    }
  ],
  "questions": []
}
```

- [ ] **Step 3: Write `plugins/lgtm/skills/review/references/quality.md`**

`<Title>` = `Code Quality`, `<C>` = `quality`, `<W>` = 12.

`## Owns` — structure of the changed code: SOLID violations, function
size, nesting depth, duplication, error-handling completeness, naming.

`## Does not own` — cross-file architecture (module layout, layering,
dependency direction across packages) and performance. A repo-written
rule about code structure is still yours, not `patterns` — you outrank
it by weight (decision 6) — but cite the rule in the message.

`## Procedure`:

```md
1. Read the reviewed repo's own numbers first (`AGENTS.md`, `CLAUDE.md`,
   `.ai/rules/**`, lint config). A bar the repo states wins outright and
   may be cited.
2. Where the repo states nothing, use these defaults and cap the finding
   at `medium` — a default is your taste, not the repo's policy:
   function > 60 lines; file > 400 lines (800 hard); nesting > 3 levels;
   parameters > 5; duplication >= 8 near-identical lines twice in the
   diff; swallowed error = any empty catch, or a catch that neither
   rethrows, returns an error, nor logs with context.
3. Judge the code as changed, not as it could ideally be rewritten. A
   pre-existing 300-line function the diff adds two lines to is not
   yours.
4. Name the harm in every message: what breaks, what cannot be tested,
   what will be misread. "Violates SRP" alone is not a finding.
```

`## Severity rubric`:

```md
| Severity | Bar | Worked example |
|---|---|---|
| `critical` | Silently loses data or hides failure in a mutating path | `orders.ts:61` wraps `await repo.save(order)` in `catch {}`; write failures vanish and the request still returns 201 |
| `high` | Structure makes a defined behaviour wrong or untestable | `payment.ts:14` instantiates `StripeClient` inside the constructor, so no test runs without network access |
| `medium` | Clear breach of a stated bar, real maintenance cost | The same 14-line block appears at `import.ts:22-35` and `import.ts:71-84` |
| `low` | Local readability nit inside changed lines | `const d = deadlineFor(order)` at `sla.ts:9`, where neighbouring identifiers are spelled out |

Cost to the PR total: `medium` 0.96, `low` 0.12 — quality rarely decides
a verdict by score. It decides one at `high` (3.00) or `critical`
(6.00), which block approval by rule.
```

Extra `## Anti-inflation` bullet: `A default bar caps at "medium". Only
a bar written down in the reviewed repo supports "high"; only
demonstrated data loss or silent failure supports "critical". If you
cannot name the harm, it is "medium".`

`## Output` JSON example:

```json
{
  "criterion": "quality",
  "findings": [
    {
      "criterion": "quality",
      "severity": "critical",
      "path": "src/api/orders.ts",
      "line": 61,
      "side": "RIGHT",
      "message": "`catch {}` around `await repo.save(order)` discards write failures while the handler returns 201, so orders are lost silently. Propagate the error and fail the request."
    }
  ],
  "questions": []
}
```

- [ ] **Step 4: Write `plugins/lgtm/skills/review/references/patterns.md`**

`<Title>` = `Patterns & Conventions`, `<C>` = `patterns`, `<W>` = 10.
The only charter whose findings carry `provenance` (decision 7).

`## Owns` — conformance to the **reviewed repository's own written
rules** (`AGENTS.md`, `CLAUDE.md`, `.ai/rules/**`), to in-repo
precedent, and to language or framework idiom.

`## Does not own` — anything owned by `security` or `quality`, and by
weight order anything owned by `spec`. Structural taste (function size,
duplication, nesting) is `quality` even when a repo rule states it. You
keep file layout and naming conventions, tooling and manifest
requirements, framework idiom, process rules.

`## Procedure`:

```md
1. **Read the reviewed repo's rule files before the diff**, in this
   order: `AGENTS.md`, `CLAUDE.md`, `.ai/rules/**`, `.cursor/rules/**`,
   `CONTRIBUTING.md`, `.editorconfig`, lint/format configs
   (`eslint.config.*`, `.ruff.toml`, `.golangci.yml`).
2. **Follow includes.** A rule file whose body is a list of `@path`
   lines is an index, not the rules: this repository's `AGENTS.md` is
   exactly `@README.md` plus `@.ai/rules/code-style.md`, so reading only
   `AGENTS.md` means reading zero rules. Open every target recursively.
3. Only then read the diff. Every finding names the exact rule file it
   is graded against, in `provenance` and again in `message`, quoting at
   most twelve words of the rule.
4. Choose `provenance` honestly:
   - `written-rule:<path>` — the repo states it. Quote it.
   - `repo-precedent:<path>` — no written rule, but existing files show
     the established way. Cite the file compared against, and only when
     at least two in-repo examples agree.
   - `general-practice` — neither. Capped at `medium` by decision 7, no
     exceptions: model taste must not be laundered as repo policy.
5. No rule files in the repo? Then only `general-practice` is available,
   nothing exceeds `medium`, and few or zero findings is correct. Say
   nothing rather than invent a house style.
```

`## Severity rubric`:

```md
| Severity | Bar | Worked example |
|---|---|---|
| `critical` | Written rule breached so a broken artifact or policy violation ships | `.ai/rules/code-style.md` requires plugin metadata in `.agents/plugins/marketplace.json`; the PR registers new `plugins/acme/` only in the Claude marketplace, so Codex installs resolve to nothing |
| `high` | Written rule breached and tooling or validation breaks | `.ai/rules/code-style.md`: "Every skill must have model and effort set in its metadata"; `plugins/acme/skills/build/SKILL.md:6` sets neither |
| `medium` | Written rule breached without tooling impact; precedent diverged from; any `general-practice` finding | `plugins/acme/scripts/build.ts:12` uses `require` while every script in `plugins/newton/scripts/` uses ESM `import` |
| `low` | Idiom nit inside changed lines, no rule and no precedent behind it | `let cutoff` at `sla.ts:14` is never reassigned; the file uses `const` throughout |

Cost to the PR total: `medium` 0.80, `low` 0.10 — the cheapest criterion
by design. `high` (2.50) and `critical` (5.00) block approval by rule,
so use them only with a written rule quoted in the message.
```

Extra `## Anti-inflation` bullets: `A general-practice provenance can
only justify medium or low severity — validate-findings rejects any
general-practice finding claimed at critical or high (decision 7).
Provenance itself is optional; omitting it is valid, but every
patterns finding should still carry one of the three provenance values
so its confidence tier is visible to the reviewer.` and `Your
preference is not a rule. Without a rule file or two agreeing in-repo
examples it is "general-practice", capped at "medium" — and if it is
also not idiomatic in the language, drop it.`

`## Output` JSON example:

```json
{
  "criterion": "patterns",
  "findings": [
    {
      "criterion": "patterns",
      "severity": "high",
      "path": "plugins/acme/skills/build/SKILL.md",
      "line": 6,
      "side": "RIGHT",
      "message": "`.ai/rules/code-style.md` requires \"model and effort set in its metadata\" for every skill; this frontmatter sets neither.",
      "provenance": "written-rule:.ai/rules/code-style.md"
    },
    {
      "criterion": "patterns",
      "severity": "medium",
      "path": "plugins/acme/scripts/build.ts",
      "line": 12,
      "side": "RIGHT",
      "message": "This script uses `require` while every script in `plugins/newton/scripts/` uses ESM `import`. Match the in-repo precedent.",
      "provenance": "repo-precedent:plugins/newton/scripts/run-hooks.ts"
    }
  ],
  "questions": []
}
```

- [ ] **Step 5: Write `plugins/lgtm/skills/review/references/performance.md`**

`<Title>` = `Performance`, `<C>` = `performance`, `<W>` = 8.

`## Owns` — algorithmic complexity, N+1 queries, I/O inside loops,
hot-path allocation, in code the diff adds or moves.

`## Does not own` — micro-optimisation without evidence. Also:
user-triggerable resource exhaustion (ReDoS, zip bomb, unbounded upload)
→ `security`; a latency or throughput budget the spec states → `spec`;
readability of a slow-but-adequate loop → `quality`.

`## Procedure`:

```md
1. Find every loop, query and I/O call the diff adds or moves. Name `n`
   — the thing that grows — and where it comes from (request body,
   table, file, page size, fan-out).
2. A finding states three things: what grows, the operation count as a
   function of `n` (queries, syscalls, comparisons), and the call site
   proving it runs on a request, render or other hot path.
3. Drop it if any of the three is missing. Bounded by a constant the
   diff shows → not a finding. Cannot name `n` → not a finding. Runs
   once at startup or in a migration → not a finding.
4. Put the alternative in the message: batch or `IN` query, precomputed
   map, hoist the read out of the loop, stream instead of buffer.
```

`## Severity rubric`:

```md
| Severity | Bar | Worked example |
|---|---|---|
| `critical` | Unbounded growth on a request path — timeouts under normal use | `users.ts:44` runs `db.user.findUnique()` once per element of the request-body `ids` array, which the handler never bounds |
| `high` | Bounded but multiplied cost on a hot path | `reports.ts:30` loads every row then filters in JS, and the endpoint is paged, so the full scan repeats per page |
| `medium` | Repeated work inside a bounded loop, cheap fix | `import.ts:58` re-reads and parses a static config file once per item, for batches up to 500 |
| `low` | Measurably wasteful, off any hot path, evidence still given | `list.ts:90` walks the same request-scoped array three times via `.filter().map().find()` |

Cost to the PR total: `medium` 0.64, `low` 0.08 — the smallest
deductions in the plugin. `high` (2.00) and `critical` (4.00) block
approval by rule, so they need the full evidence set from step 2.
```

Extra `## Anti-inflation` bullet: `No numbers, no finding. "Use a Map
instead of Array.find" over a fixed five-element list is exactly the
micro-optimisation this charter forbids.`

`## Output` JSON example:

```json
{
  "criterion": "performance",
  "findings": [
    {
      "criterion": "performance",
      "severity": "critical",
      "path": "src/api/users.ts",
      "line": 44,
      "side": "RIGHT",
      "message": "This loop issues one `db.user.findUnique` per element of the unbounded request-body `ids` array, so query count grows with caller-controlled n on the request path. Use a single `IN` query."
    }
  ],
  "questions": []
}
```

- [ ] **Step 6: Verify all five charters**

Self-check each file; one `no` means that charter is not done:

1. Title names the criterion string and its weight.
2. `## Owns` and `## Does not own` both present; `Does not own` re-routes
   at least two examples by name to the criterion that owns them.
3. `## Severity rubric` has exactly four rows — `critical`, `high`,
   `medium`, `low` — each with a bar and a worked example naming a file,
   a line and the deviation, plus the per-severity cost to the total.
4. `## Output` holds exactly one fenced `json` block with a complete
   `AgentResult` and every `Finding` field from `types.ts` on each
   finding, plus `provenance` on every finding in `patterns.md`.
5. `## Anti-inflation` and `## Questions` present, including this step's
   criterion-specific bullets. No placeholder tokens (the usual
   to-do/fix-me markers), no unsubstituted angle-bracket template slots
   from the Shared blocks section, no "see the other charter" — each
   file is dispatched alone.

From the repository root:

```bash
grep -rniE '[T]BD|[T]ODO|[F]IXME|<[C]>|<[W]>|<[T]itle>' plugins/lgtm/skills/review/references/ && echo FAIL || echo OK
for f in spec security quality patterns performance; do p="plugins/lgtm/skills/review/references/$f.md"; echo "$f $(wc -c < "$p") $(grep -c '^## ' "$p")"; done
```

Expected: `OK`, then five lines with byte count ≥ 2000 and heading count
exactly `7`.

```bash
node --input-type=module -e '
import { readFileSync } from "node:fs";
const v = await import("./plugins/lgtm/scripts/lib/validate-findings.ts");
const dir = "plugins/lgtm/skills/review/references/";
for (const f of ["spec", "security", "quality", "patterns", "performance"]) {
  const re = new RegExp("\\u0060{3}json\\n([\\s\\S]*?)\\u0060{3}", "g");
  const b = [...readFileSync(dir + f + ".md", "utf8").matchAll(re)].map((m) => m[1]);
  if (b.length !== 1) throw new Error(f + ": want 1 json block, got " + b.length);
  const r = JSON.parse(b[0]);
  if (r.criterion !== f) throw new Error(f + ": criterion mismatch");
  v.parseAgentResult(r); // throws AgentResultValidationError on breach
  if (f === "patterns" && r.findings.some((x) => !x.provenance)) throw new Error("patterns: missing provenance");
  console.log(f + ": ok (" + r.findings.length + " findings, " + r.questions.length + " questions)");
}
'
```

If a block fails, fix the example, never the validator.

Expected output:

```
spec: ok (1 findings, 1 questions)
security: ok (1 findings, 0 questions)
quality: ok (1 findings, 0 questions)
patterns: ok (2 findings, 0 questions)
performance: ok (1 findings, 0 questions)
```

Report DONE with the five byte counts and the checker output.
