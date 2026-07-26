---
plan: remove-context-monitor
created: 2026-07-26
status: in_progress
tasks: 1
---

# Remove context monitor hook

## Goal

Delete the advisory context-usage hook (`context-estimate.ts`) and its
entire config surface. It cannot reliably reflect a session's real
context window — `ASSUMED_CONTEXT_WINDOW_TOKENS` is a hardcoded
200,000 constant, and no field on the `PostToolUse` hook payload or in
the transcript reliably reveals whether an extended-context (1M)
session is active — so it produces false "context exhausted"
warnings on exactly the sessions where it matters least.

## Non-goals

- Not building a corrected/replacement context-usage estimator. A
  fix (real `usage`-token numerator from the transcript + a
  user-declared `window_tokens` config field) was evaluated during
  brainstorm and explicitly rejected in favor of outright removal.
- Not changing any other hook. `SessionStart` → `session-start.ts`
  (reindexing/digest) is untouched.
- Not introducing a replacement config knob for window size — the
  entire `context_monitor` surface goes away, not just its wiring.

## Decisions

| #   | Decision                                                                                                                                                                                      | Rationale                                                                                                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Full purge: delete the script, its test, its hook wiring, its config schema/validation, and its docs mention — not a partial removal that leaves the config key inert                         | An unused, still-validated `context_monitor` key is a dead-knob code smell (YAGNI)                                                                                            |
| 2   | Delete the `PostToolUse` key from `plugins/newton/hooks/hooks.json` entirely, rather than leaving `"PostToolUse": []`                                                                         | `context-estimate.ts` was its only handler; an empty array is unclaimed hook-point noise with no current owner                                                                |
| 3   | Single task, no split between code removal and docs update                                                                                                                                    | The whole diff is small and almost entirely deletions/trims; splitting would be pure process overhead for no coordination benefit                                             |
| 4   | No lifecycle hooks (`before_plan`/`after_plan`/`before_work`/`after_work`) for this plan; default executor; `effort: low` on the one task                                                     | Mechanical removal with no design risk and no need for custom guard-rail scripts                                                                                              |
| 5   | No prerequisite plans                                                                                                                                                                         | Independent of any other in-flight or archived plan                                                                                                                           |
| 6   | The task must explicitly re-verify ≥95% line/function coverage on `plugins/newton/scripts/lib/config.ts` after deleting the `context_monitor` branch — not just confirm the test suite passes | Deleting a validated branch can leave the coverage percentage satisfied by a shorter denominator while masking an untested edge left behind; verify the gate, don't assume it |

## Architecture (before → after)

```mermaid
flowchart LR
    subgraph Before
        PTU[PostToolUse event] --> CE[context-estimate.ts]
        CE --> CFG1["config.ts: context_monitor.warn_at"]
        SS1[SessionStart event] --> SST1[session-start.ts]
    end
    subgraph After
        SS2[SessionStart event] --> SST2[session-start.ts]
    end
```

## Task dependency-order table

| #   | Slug                   | Requires | Files touched                                                                                                                                                                                                                                    |
| --- | ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | remove-context-monitor | —        | `plugins/newton/hooks/hooks.json`, `plugins/newton/scripts/context-estimate.ts` (deleted), `plugins/newton/tests/context-estimate.test.ts` (deleted), `plugins/newton/scripts/lib/config.ts`, `plugins/newton/tests/config.test.ts`, `README.md` |
