---
plan: synapse-branch-protection-policy
created: 2026-08-12
status: done
supersedes: .newton/specs/2026-08-09-synapse-orchestrator (Decision 14 only)
---

# Synapse Branch-Protection Policy — Revision

**Status:** Approved
**Date:** 2026-08-12
**Author:** Leonardo (design captured by Claude via native /plan mode)

## Goal

Reverse Decision 14 from `.newton/specs/2026-08-09-synapse-orchestrator/000-overview.md`.
That decision made Synapse verify the target repo's default branch has
required-approval branch protection configured, and refuse loudly
before doing anything else if it does not. This revision removes that
precondition: Synapse now always checks out the default branch,
creates a `feature/<plan-basename>` branch, does the work, and opens a
PR — unconditionally, regardless of whether branch protection is
configured. Whether to turn protection on is the repo owner's own
operational call, not something Synapse gates on.

This is a narrow amendment. It does not touch Decisions 1-13 or 15-17
of the 2026-08-09 overview, which stays in place untouched as the
historical record of what was approved and built at the time.

## Decision

| #  | Decision | Rationale |
| -- | -------- | --------- |
| 14 (revised) | Synapse no longer verifies branch protection before running autonomously. `synapse:intake` and `synapse:ship` both drop the preflight check; `synapse:ship` always branches off the default branch (`feature/<plan-basename>`) and opens a PR regardless of the target repo's protection settings. | Original Decision 14's rationale was that Decision 12 (single identity pushes and self-reviews) has no other safety backstop. On review, the actual irreversible action — merging — was already independently hard-gated to "always a human" in `ship/SKILL.md`'s own Hard Gates (Non-goals: Auto-merge), unconditionally of branch protection. That gate is untouched by this revision and remains the real backstop. Where protection *is* configured, Decision 13's existing `review-fallback.ts` (GitHub 422 "Can not approve your own pull request" → falls back to a `COMMENT` review) still forces a second human's approval before merge is even possible — no new code needed for that case. Where it is not configured, a human still has to click merge themselves; that operational choice belongs to the repo owner, not to a precondition Synapse enforces on their behalf. |

## Consequences

- `plugins/synapse/scripts/preflight.ts` and its test are deleted —
  nothing calls `runPreflightChecks` anywhere in the repo anymore.
- `synapse:ship`'s branch prefix changes from `synapse/<plan-basename>`
  to `feature/<plan-basename>`, aligning with this repo's own allowed
  branch prefixes (hotfix/release/feature/enhancement/fix/migration).
- The `ship-refused` outcome in `synapse:run`'s report — which only
  ever fired from `synapse:ship`'s now-removed Entry Gate — is removed
  from `run/SKILL.md` and `references/report-template.md` as an
  unreachable state.
- `synapse:intake`, `synapse:ship`, `synapse:run`'s SKILL.md files,
  `plugins/synapse/README.md`, and `plugins/synapse/.codex-plugin/plugin.json`
  are reworded to stop describing a preflight check that no longer
  exists.

## Non-goals

- Does not change Decision 12 (single identity) or Decision 13
  (self-approval-rejection fallback) — both stand as originally
  written; this revision only removes the *precondition check*, not
  the mechanisms that make self-review safe when protection is on.
- Does not add any new branch-protection tooling (e.g. an
  informational, non-blocking check) — branch protection is out of
  scope for Synapse to inspect at all now, not merely non-blocking.
- Does not touch `plugins/lgtm/scripts/preflight.ts` (an unrelated gh
  CLI version/auth check) or `plugins/lgtm/scripts/lib/threads.ts`'s
  own unrelated "Decision 14" (a different spec's numbering).
