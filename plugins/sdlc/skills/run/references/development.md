# Development through a PR

1. Read fresh Jira context and start mode `develop`. Verify GitHub with `doctor`.
   Run `branch` while still in context and before creating demand artifacts. It
   verifies the configured origin, fetches the default branch, and creates
   `feature/<lowercase-issue>`. An existing conflicting branch requires inspection,
   not deletion or reset. Commit only the user's scoped changes.
2. Follow [refinement](refinement.md), using this run rather than starting a separate
   refinement. Satisfy ready gates; advance to planning. Use `assets/plan.md` for
   solution, task order, validation, and relevant rollout/recovery considerations.
   Add an ADR only for a meaningful architectural decision. Record the plan artifact.
3. Advance to implementation and execute tasks sequentially. Preserve repository
   standards. Use the shortest adequate testing approach; a bug needs a regression
   check, while a reversible content edit does not need implementation-mirroring tests.
4. Commit code and technical documents, then run `capture-head`. Run `checks` with
   mappings from configured command IDs to acceptance IDs. The command executes
   the real checks and captures outputs, exit status and Git revision. Record any
   additional manual acceptance evidence with exact steps and results at that HEAD.
5. Review the diff against the brief, acceptance criteria, repository conventions,
   and relevant failure modes. Record a `review` evidence entry, explicitly labeled
   as agent self-review. Record each configured `review/<gate>` with evidence.
   Missing evidence is pending, not passed. Never send an APPROVE review for your own PR.
6. For a failed check/review, record `retry` against a stable failure ID before each
   correction round. At most two rounds. Commit fixes, recapture HEAD, rerun affected
   verification plus required project checks, and review again. New HEAD invalidates
   previous code evidence. Escalate unresolved failures with actual outputs.
7. Advance implementation to verification. If verification is incomplete, a draft
   PR can still expose work when useful. Advance to pull_request only after local
   verification passes. Use `assets/pr.md`; store the body in ignored local storage.
8. Re-read Jira and run `observe` before publishing. Run `pr`; it pushes the feature
   branch, finds/reuses a matching PR or creates a draft, checks observed CI, and
   promotes only with sufficient evidence. Pending/failed CI leaves a draft. If CI
   has not reported yet and `requireCi` is true, stop with pending status and resume
   later; do not wait indefinitely or claim success. `pr` never merges.
9. For an existing PR, inspect its current title/body and preserve human edits. The
   `pr` command deliberately does not replace an existing body. If updates are
   needed, use `managed-body` with a previously observed block hash, re-read the
   remote body immediately before editing, and apply the merged body through
   `gh pr edit --body-file <file>`. On divergence, reconcile; do not overwrite.
10. Record the observed PR and advance to ready only when it is actually ready for
    human review. Publish Jira summary/links and the mapped inReview transition.
    An opened draft is not sufficient for this transition. Release the writer lease.

CI and human edits can change after any observation. Reports must name the verified
HEAD and observation time. Resume rechecks the remote state rather than relying on
an old ready label. Merge, production deployment, and the final Done decision remain
with people. No automatic changes to branch protection, priorities, or assignees.
