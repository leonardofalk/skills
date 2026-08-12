# Synapse Run Report Template

One report at the end of a `synapse:run` run, covering every item
`synapse:intake` resolved and the outcome of running each item's
own `synapse:brainstorm` → `synapse:ship` pipeline to completion:

    ## Synapse run report: <raw input>

    | Item | Ref | Outcome | Plan dir | PR |
    | ---- | --- | ------- | -------- | -- |
    | 1    | owner/repo#42 | promoted     | <plan-dir> | <PR URL> |
    | 2    | owner/repo#43 | escalated    | <plan-dir> | <PR URL> |
    | 3    | owner/repo#44 | ship-refused | <plan-dir> | —        |

    **Escalations**
    - Item 2 (<ref>): <reason from synapse:ship's own report — a
      `spec`-criterion finding, or 2 retries exhausted>. Plan dir
      <plan-dir>, draft PR <PR URL> stays open for a human
      decision, never another automatic pass.

    **Ship refusals**
    - Item 3 (<ref>): `synapse:ship`'s own Entry Gate refused
      before opening any PR — <refusal message, verbatim>. Plan
      dir <plan-dir> stays at `status: ready`; no PR exists to
      review.

    **Brainstorm counters**
    - Item 1 (<ref>): <one-line summary of which question(s), if
      any, used a `COUNTER:` reply, from synapse:brainstorm's own
      Report>. Omit an item's line entirely when its brainstorm
      pass never countered.

    **Nothing to do**
    - <raw input>: <reason — either "matched zero issues" or the
      `stderr` relayed verbatim from a `synapse:intake` refusal>.
      The table above is empty; no item was ever processed.

    **Suggested next actions**
    - The single most useful thing the user should do first.

Keep notes to one line each; the labeled sections above carry the
detail. Report facts (plan dir paths, PR URLs, exit reasons), not
reassurance. Omit any section above whose bucket is empty for this
run — never print an empty "Escalations" or "Ship refusals" heading
with nothing under it. "Nothing to do" and the item table are
mutually exclusive: `synapse:intake` either terminates the whole
run before any item exists (fill in "Nothing to do" only), or it
returns one or more items and the table plus the per-item sections
below it get filled in instead.
