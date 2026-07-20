# Consolidated Delivery Report Template

One report at the end of a `newton:work` run:

    ## Delivery report: <plan> (<plan-dir>)

    | Task | Slug | Status | Wave | Notes |
    | ---- | ---- | ------ | ---- | ----- |
    | 1    | ...  | done   | 1    | commit <short-sha> |
    | 2    | ...  | failed | 2    | <one-line reason> |
    | 3    | ...  | blocked| 3    | blocked by 2 |

    **Failures**
    - Task 2 (<slug>): what failed (exact step/command), the error
      output that matters, and the suspected cause.

    **Blocked chains**
    - 2 → 3 → 5: unblock by fixing task 2, then
      `plan-status.ts <PLAN_DIR> task 2 pending` and re-run newton:work.

    **Suggested next actions**
    - The single most useful thing the user should do first.

Keep notes to one line each; the Failures section carries the detail.
Report facts (exit codes, test counts), not reassurance.
