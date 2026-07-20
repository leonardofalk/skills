---
plan: newton-planning-core
created: 2026-07-19
status: approved
tasks: 12
---

# Newton Planning Core — Design

**Status:** Approved (pending final spec review)
**Date:** 2026-07-19
**Author:** Leonardo (design captured by Claude via superpowers:brainstorming)
**Sub-project:** A of 4 (B: RFC/ADR generation, C: knowledge server, D: visual UI — each gets its own spec → plan → implementation cycle later)

## Goal

Replace Newton's `planning-stub` with its real skill suite: a planning
framework that produces hallucination-resistant plans by construction —
small-context fan-out authoring, deterministic verification, and
DAG-driven parallel delivery orchestration. Newton owns the full
lifecycle (interview → plan → delivery) but its skills never write
implementation code; dispatched executor subagents do.

## Non-Goals

- **RFC/ADR generation (sub-project B).** The overview format designed
  here is B's future input — human-readable prose plus frontmatter —
  but no rendering skill ships in A.
- **Knowledge graph / RAG server (sub-project C).** No local server, no
  codebase scanning, no retrieval. C will be designed as an MCP server
  inside the Newton plugin.
- **Visual UI (sub-project D).** No plan preview or graph debugging UI.
- Newton writing implementation code itself, ever.
- Multi-user or hosted scenarios; this remains a personal, local-only
  plugin.

## Decisions

| # | Question | Decision | Why |
| - | -------- | -------- | --- |
| 1 | Sub-project order | Planning core (A) first; B, C, D deferred | Everything else consumes A's plan format; A is skills-only, no server |
| 2 | Plan vs. execute | Newton plans AND orchestrates delivery, but never writes implementation code — executors do | Resolves the conflict between the old manifest ("never executes") and the parallel-delivery requirement |
| 3 | Skill inventory | Three skills: `brainstorm`, `plan`, `work`; verification folds into `plan` automatically | One skill per user-facing phase; verification is not a phase the user invokes |
| 4 | Plan file format | Existing `.ai/specs/YYYY-MM-DD-{slug}/NNN-{slug}.md` layout + YAML frontmatter per file | Deterministic orchestration needs a parseable DAG; prose `Requires:` lines are fragile |
| 5 | Task authoring | Always fan-out: one subagent per task file, no size threshold | Uniform process; accepted overhead on small plans for consistency |
| 6 | Verification | Deterministic TypeScript lint first, then one verifier subagent per task | Script gates are free and instant; agents catch semantics scripts cannot |
| 7 | Delivery failure policy | Autonomous: mark failed, block only dependents, keep independent branches running, one consolidated report | Maximizes parallel throughput — the point of the DAG |
| 8 | Lifecycle entry | Full lifecycle: Newton owns the interview (`brainstorm`) | Self-contained; codifies the user's global planning rules; no dependency on superpowers path conventions |
| 9 | Lifecycle hooks — home | Declared in `000-overview.md` frontmatter, captured during brainstorm | The overview always exists before task files, so `before_write` can execute; task files cannot gate their own creation |
| 10 | Lifecycle hooks — set | `plan.before_write`, `plan.after_write` (phase-level), `work.before_task`, `work.after_task` (per-task) | Covers authoring and delivery customization without hook sprawl |
| 11 | Hook failure semantics | Blocks the phase; per-hook `continue_on_error: true` opt-out | Fail fast, never silently swallow errors |
| 12 | Settings config | `<project-root>/newton.yml` — global settings only, never hooks | Settings and per-plan hooks are different lifetimes; one home each |
| 13 | Task size budget | Default warn > 16 KB, fail > 32 KB; configurable in `newton.yml` | ~1–4k tokens keeps executor context small; the global 06-plans "128–156 KB" rule contradicts Newton's premise and must be corrected (follow-up) |
| 14 | Context monitor | Plugin-native Claude Code hook estimates context usage from the session transcript; warns at a configurable threshold (default 50%) | Best-effort advisory only; deterministic lint gates remain the hard guarantee |
| 15 | Custom executors | Optional `agent:` and `skills:` fields in task frontmatter | User's own agents/skills execute specific tasks; distinct from lifecycle hooks |
| 16 | Commit per task | Mechanic mandated (configurable `work.commit_per_task`, default true); commit message format delegated to the consuming user's own rule structure | Newton never embeds anyone's commit template; user rules reach executors via their own context |
| 17 | Rewrite loop | Targeted: only failed tasks rewritten by a fresh subagent, max 2 attempts, then stop and ask the user | No thrashing; failures surface instead of burning tokens |

## Architecture

```mermaid
flowchart LR
    A["newton:brainstorm\n(interview → design)"] -->|"000-overview.md\nstatus: approved"| B["newton:plan\n(fan-out + auto-verify)"]
    B -->|"N task files\nstatus: ready"| C["newton:work\n(wave dispatch)"]
    B -->|"lint/review failures"| B
    C -->|consolidated report| D([done])

    S["scripts/ (TypeScript)\nlint · waves · status · context"] -.-> B
    S -.-> C
    Y["newton.yml\n(global settings)"] -.-> B
    Y -.-> C
```

Three user-facing skills, one shared deterministic script layer. Every
phase transition is gated by a script, not by agent judgment.

### `newton:brainstorm`

Codifies the global planning rules as a skill: interview one question
at a time, each with a recommended answer; walk the design tree
resolving dependent decisions in order; research the 5 W's before the
2 H's. During the interview it also captures any lifecycle hooks and
custom executors the user wants for this plan. Output:
`.ai/specs/YYYY-MM-DD-{slug}/000-overview.md` with frontmatter —
contextual architecture, file map, scope, task dependency order, no
executable steps. Ends by asking the user to approve; approval flips
frontmatter `status: draft → approved`.

### `newton:plan`

```mermaid
sequenceDiagram
    participant U as User
    participant L as Lead agent
    participant S as scripts/
    participant W as Writer subagents (1 per task)
    participant V as Verifier subagents (1 per task)

    L->>S: lint 000-overview (status must be approved)
    L->>L: derive one skeleton per task (id, goal, requires, files)
    L->>S: validate skeleton DAG (acyclic, unique ids)
    L->>L: run before_write hooks, capture output
    par one writer per task, always
        L->>W: overview + skeleton + hook output
        W->>W: write NNN-{slug}.md (full code, exact commands, no placeholders)
    end
    L->>S: lint all task files (schema, DAG, paths, size, placeholders, wave collisions)
    par one verifier per task
        L->>V: task file + overview
        V->>L: semantic findings (invented APIs, unrunnable commands, contradictions)
    end
    L->>W: targeted rewrites (failed tasks only, fresh subagent, max 2 attempts)
    L->>L: run after_write hooks
    L->>U: plan ready (status: ready) or stop-and-ask
```

Pipeline rules:

1. **Approval gate** — refuses to fan out unless the overview has
   `status: approved`.
2. **Skeletons are the DAG** — acyclicity is validated before any
   writing starts.
3. **`before_write` hook output is injected verbatim** into every
   writer's prompt (hook output is usable context, not a log line).
4. **Writers receive exactly**: overview + their skeleton + hook
   output. Nothing else.
5. **Lint always precedes verifier agents** — free checks first.
   Lint also flags same-wave file collisions: two parallel tasks
   touching the same file are forced into a dependency or flagged.
6. **Rewrite loop is targeted** — only failed tasks, max 2 attempts,
   then stop and ask the user.
7. **`after_write` hooks** run once everything passes; overview flips
   to `status: ready`.

### `newton:work`

1. **Entry gate** — script confirms `status: ready` and re-lints
   (files may have been hand-edited since `newton:plan` ran).
2. **Wave computation** — `plan-waves.ts` topologically sorts task
   frontmatter; wave N dispatches only when all `requires` are `done`.
3. **Dispatch** — executors run in parallel per wave. Each receives:
   overview + its task file + `before_task` hook output. Frontmatter
   `model`/`effort` select the executor's model; `agent:`/`skills:`
   route to the user's custom executors.
4. **Status transitions** — written only by `plan-status.ts`:
   `pending → in_progress → done | failed`; dependents of a failure
   flip to `blocked`. Independent branches keep running.
5. **`after_task` hooks** — run on task completion (e.g., the
   project's test suite). A failing hook marks the task `failed`; a
   task is not done until its gate passes.
6. **Commit per task** — each completed task ends in a git commit
   (configurable, default on). Message format comes from the consuming
   user's own rules, which reach executors via their normal context;
   Newton mandates only the mechanic. This makes runs resumable:
   re-running `newton:work` skips `done`, retries `failed`/`blocked`
   after the user intervenes.
7. **Consolidated report** — one table at the end: per-task status,
   failure reasons, blocked chains, suggested next actions.

## Plan Format & Schemas

Task file (`NNN-{slug}.md`) frontmatter — the orchestration contract:

```yaml
---
task: 3
slug: build-lint-script
requires: [1, 2]        # task numbers → the DAG
status: pending         # pending | in_progress | done | failed | blocked
model: sonnet           # executor model hint
effort: medium
agent: my-custom-agent  # optional — user's own executor agent
skills: [my-skill]      # optional — skills the executor must load
files:                  # files this task creates/modifies
  - plugins/newton/scripts/lint-plan.ts
---
```

Overview (`000-overview.md`) frontmatter:

```yaml
---
plan: newton-planning-core
created: 2026-07-19
status: draft           # draft | approved | ready | in_progress | done
tasks: 6
hooks:                  # per-plan lifecycle hooks, captured in brainstorm
  plan:
    before_write:
      - uses: skill:my-verify-skill    # skill:<name> | script:<path>
        continue_on_error: false       # default false — failure blocks
    after_write: []
  work:
    before_task: []
    after_task:
      - uses: script:scripts/run-tests.ts
---
```

Project settings (`<project-root>/newton.yml`) — settings only, never
hooks:

```yaml
plan:
  task_size:
    warn_kb: 16
    fail_kb: 32
  rewrite_attempts: 2
work:
  commit_per_task: true
context_monitor:
  warn_at: 0.5          # advisory warning threshold
```

Missing file or missing keys fall back to these defaults; an invalid
`newton.yml` (unknown keys, wrong types) fails lint loudly rather than
being silently ignored.

## Repository Layout (after this sub-project)

```
plugins/newton/
├── .claude-plugin/
│   └── plugin.json           # 0.1.0 → 0.2.0, corrected description
├── skills/
│   ├── brainstorm/
│   │   ├── SKILL.md
│   │   └── references/       # interview guide, question patterns
│   ├── plan/
│   │   ├── SKILL.md
│   │   └── references/       # skeleton spec, verifier checklist
│   └── work/
│       ├── SKILL.md
│       └── references/       # report template
├── scripts/                  # shared, TypeScript, Node type-stripping
│   ├── lint-plan.ts          # schema, DAG, paths, size budget, placeholders, collisions
│   ├── plan-waves.ts         # topological sort → dispatch waves
│   ├── plan-status.ts        # sole writer of status transitions
│   └── context-estimate.ts   # advisory monitor helper
└── hooks/                    # Claude Code native hooks (context monitor) — internal
```

The `planning-stub` skill is deleted. Both `plugin.json` and the root
`marketplace.json` descriptions change from "writes plans, never
executes them" to: *"Planning framework: interview → fan-out plan
writing → verification → delivery orchestration. Newton never writes
implementation code; dispatched executors do."*

Every SKILL.md carries `model`, `effort`, `author`, `created_at`,
`updated_at` (repo code-style rule). Brainstorm and the plan lead run
high effort; verifiers and executors inherit per-task `model`/`effort`
hints — that is the cost-optimization lever. Non-deterministic prompt
material lives in per-skill `references/`, loaded on demand. Skills
reference shared scripts via `${CLAUDE_PLUGIN_ROOT}/scripts/`.

## Error Handling

- Scripts fail fast (`process.exit` non-zero) with explicit messages
  naming the file, field, and expected value; skills surface script
  stderr verbatim — never summarized away.
- Lifecycle hook failures block the phase unless that hook declares
  `continue_on_error: true`.
- The rewrite loop stops after 2 attempts per task and asks the user
  instead of thrashing.
- `newton:work` re-lints on entry so hand-edited plans cannot smuggle
  in a broken DAG.
- Status frontmatter is written only by `plan-status.ts` — no agent
  ever edits status prose by hand, so state cannot drift from what the
  orchestrator believes.

## Testing Strategy

- **Unit** — `node:test` on every script in `scripts/`: frontmatter
  parsing, DAG validation (cycles, unique ids, missing requires), wave
  computation, size budgets, status transitions, `newton.yml`
  validation. TDD, ≥95% coverage.
- **Integration** — the lint/waves/status scripts run against fixture
  plan directories: one valid plan, plus deliberately broken fixtures
  (cyclic DAG, duplicate task ids, dead file references, oversized
  task, same-wave file collision, invalid hook declaration).
- **E2E** — `claude plugin eval` cases per skill, exercising the real
  install → invoke path. This closes the E2E gap the marketplace spec
  deferred: Newton now has real behavior to grade.

## Open Items for Implementation

- **Context monitor mechanism** — the transcript-based token estimate
  and per-subagent visibility must be verified against Claude Code's
  actual hook payloads during implementation. The design decision is
  fixed (best-effort advisory, configurable threshold); only the
  measurement mechanism is investigated at build time. If per-subagent
  measurement proves impossible, the monitor ships session-level only.

## Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task.
> Task files `001`–`012` in this folder each carry Newton-format YAML
> frontmatter (dogfooding) and checkbox steps.

**Goal:** Build Newton's planning core — 3 skills, 6 library modules,
4 CLIs, native context-monitor hook — inside `plugins/newton/`.

**Architecture:** Zero-dependency TypeScript executed directly by Node
v24 type stripping (plugins are copied on install with no `npm install`
step, so no `node_modules` may be required at runtime). Pure-function
libraries under `scripts/lib/`, thin CLI entry points under `scripts/`
guarded by `import.meta.main`, skills as prose referencing the CLIs
via `${CLAUDE_PLUGIN_ROOT}`.

**Tech Stack:** TypeScript (erasable-syntax only — no enums, no
namespaces, no parameter properties), `node:test` + `node:assert`,
Node ≥ 24.

### Global Constraints

- Zero runtime npm dependencies; `plugins/newton/package.json` exists
  only to pin `"type": "module"` and is never published.
- Relative imports must use explicit `.ts` extensions (Node type
  stripping requires them).
- Immutability: library functions never mutate inputs; file writes
  happen only in CLI mains.
- Coverage gate: `make test` enforces ≥95% line and function coverage
  over `plugins/newton/scripts/lib/**` (CLI `main()`s run in child
  processes during tests, invisible to in-process coverage — they are
  verified behaviorally by the CLI tests).
- Every commit message: `<type>: <description>` (≤72 chars), body ends
  with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- All SKILL.md files carry `name`, `description`, `model`, `effort`,
  `author`, `created_at`, `updated_at` frontmatter (probe-validated
  against `claude plugin validate --strict` on 2026-07-19).

### Task Dependency Order

| Task | Slug | Requires | Wave |
| ---- | ---- | -------- | ---- |
| 1 | yaml-frontmatter | — | 1 |
| 2 | plan-model | 1 | 2 |
| 3 | dag-waves | 2 | 3 |
| 4 | config | 1 | 2 |
| 5 | lint | 2, 3, 4 | 4 |
| 6 | status | 2 | 4 |
| 7 | context-monitor | 4 | 3 |
| 8 | brainstorm-skill | 6 | 5 |
| 9 | plan-skill | 5, 6 | 5 |
| 10 | work-skill | 3, 5, 6 | 5 |
| 11 | manifests-cleanup | 8, 9, 10 | 6 |
| 12 | e2e-verification | 7, 11 | 7 |

### Plan-Time Deviations from the Design (grounded 2026-07-19)

- **E2E tier:** `claude plugin eval` is early-access gated on this
  machine (`eval init` refuses to run), so eval cases cannot be
  authored against a real schema yet. Task 12 substitutes a
  deterministic end-to-end lifecycle test (fixture plan → lint → waves
  → status transitions → report) plus a manual install/invocation
  checklist. Authoring `evals/**/case.yaml` moves to the follow-ups
  below until eval exits early access.
- **Lint file-existence rule refined:** frontmatter `files:` entries
  name files a task *creates or* modifies, so blanket existence checks
  would fail on every legitimate create. Lint enforces path sanity
  (relative, inside the repo, no `..`) and same-wave collisions;
  existence claims about *referenced* code are the semantic verifier
  agent's job.

## Follow-ups (outside this sub-project)

- **Author `evals/**/case.yaml` E2E cases** once `claude plugin eval`
  exits early access on this machine.
- **Correct the global `06-plans` rule** — replace the "128–156 KB"
  task-size guidance with the `newton.yml` budget defaults (warn 16 KB,
  fail 32 KB); the current wording contradicts small-context planning.
  *(Done 2026-07-19 — the global rule now matches.)*
- **Sub-project B** — RFC/ADR generation consuming the overview + task
  files produced here.
- **Sub-project C** — knowledge graph / RAG server as an MCP server in
  the Newton plugin, feeding `brainstorm` and `plan` with retrieved
  context.
- **Sub-project D** — visual UI for plan preview and graph debugging.
