# Status and resumption

`status` reads only; it never claims a lease, creates state, calls GitHub, or writes
Jira. Explain that the stored snapshot can be stale. For live status, read Jira and
GitHub without recording mutations and compare their timestamps/HEAD with the run.
Show activity, phase, blockers, evidence, pending publications, and next action.

To resume:

1. Read status and original mode. Claim the run with this host session's owner ID.
   A lease held by another session requires a coordinated handoff. Leases do not
   expire silently. After a confirmed interrupted session, release its recorded
   token before claiming; never remove a live process lock to force progress.
2. Read Jira through MCP and run `observe`. A business-context change sets
   `pendingSource`, blocking advancement and publication. Explain the difference,
   ask any critical questions, then record `reconcile` with rationale. This resets
   gates/artifacts/evidence for revalidation, while preserving history, branch, PR,
   and correction counts. Reconfirm critical answers against the changed context.
3. Verify current Git branch/HEAD, actual PR state and check results. If HEAD changed,
   capture it again and revalidate; never carry test results to a different commit.
4. For every pending external operation, read the remote target and search for its
   marker or intended status. Confirm an observed success. If the previous outcome
   is unknown, stop for reconciliation instead of blindly retrying a creation.
5. Continue only the original activity; release its lease on completion or yielding.

Local checkpoints and logs live under ignored `.sdlc/local/`; shared profile and
technical documents live in Git, and demand summaries/links in Jira. A fresh clone
does not inherit a local writer lease or verification receipts. Reconstruct context
from Jira, committed documents and GitHub, start a fresh local run, and revalidate
the evidence. Never present reconstructed assumptions as historical observations.

This is one writer per demand, not a distributed work scheduler. Coordinate the
active writer across machines using the squad's existing Jira ownership/handoff
practice. A local lock protects processes sharing a checkout only.
