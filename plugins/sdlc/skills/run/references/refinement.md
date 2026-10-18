# Refinement

Read the demand, linked decisions and relevant repository behavior. Keep the fetch
scoped to this demand; do not ingest an entire Jira project or unrelated documents.

Use `assets/brief.md` to capture the problem, intended users/outcome, scope and
non-goals, numbered acceptance criteria, dependencies, and open decisions. Cite
the origin of facts; distinguish hypotheses. Add UX, accessibility, performance,
security, migration, and operation requirements only when relevant to the change.
Product owns intent, design owns experience, engineering owns the solution, and
QA contributes observable scenarios. Do not simulate their approval.

For an existing issue:

1. Start mode `refine`, or claim an unfinished refinement. Save the brief under
   `.sdlc/work/<ISSUE>/brief.md`. Record the artifact and acceptance IDs with the CLI.
2. Record critical decisions immediately. Ask only the decisions that prevent a
   correct next step, with your recommendation and tradeoff. Preserve unanswered
   questions in the brief; an incomplete brief is useful but not Ready.
3. Advance context to refinement. Record each satisfied `ready/<gate>` with a
   source reference and explanation; do not attest merely because a section exists.
4. Advance to completed only when the configured ready gates and decisions pass.
   A completed refinement means its deliverable is ready, not the Jira issue is Done.
5. Publish authorized Jira improvements using the reconciliation/journal procedure
   in [integrations](integrations.md). Do not create implementation branches or PRs.

A precise bug can use reproduction, expected/actual behavior, affected scope, and
regression criteria in the same brief. Do not demand a full PRD for a small fix.
Large or uncertain requests should be sliced into independently meaningful demands;
identify external dependencies without implementing other repositories.

When a completed refinement is later requested for development, explicitly start a
new `develop` activity via `restart`. Reuse the existing brief as input, re-read Jira,
and revalidate its claims. The old activity remains archived; its scope never changes.
