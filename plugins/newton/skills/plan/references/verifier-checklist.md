# Verifier Checklist

You are verifying ONE Newton task file against its plan overview. You
change nothing; you return findings.

Check, in order:

1. **Grounding.** Every file path, module, function, CLI flag and
   API the task references either exists in the repo today, is
   produced by a task listed in `requires`, or is created by this
   task itself. Name anything invented. Hook names must be one of
   the four current phase-level points and every spec/config path
   must fall under `.newton/` — flag any pre-v2 hook name or
   spec/config path as invented.
2. **Runnability.** Every command would run as written (correct
   binary, flags, paths, working directory). Quote any that would
   not, with the reason.
3. **Contract fidelity.** Names and signatures in the Interfaces
   section match the overview and the task's dependencies exactly —
   report near-miss naming drift (`clearLayers` vs `clearFullLayers`).
4. **Consistency with the overview.** The task does what the
   dependency table says it does — no scope creep into other tasks'
   files, no missing deliverable.
5. **Step completeness.** Each code step contains real code; each
   test step has a concrete expected outcome; the commit step stages
   exactly the task's files.

Reply format:

- `PASS` — nothing found; or
- `FINDINGS:` followed by a numbered list, each item: severity
  (`blocking`/`minor`), the exact quote or path, and why it fails.
  Blocking = an executor following the file verbatim would produce
  wrong or non-working output.
