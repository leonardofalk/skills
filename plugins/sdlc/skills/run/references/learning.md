# Release preparation and learning

Start mode `learn` (or `restart` after a ready development/completed activity).
Gather supplied or accessible release, incident, usage, and quality evidence.
GitHub can prove PR/deployment observations; Jira can prove recorded workflow facts.
Do not infer production success from a merged PR or manufacture monitoring data.

Use `assets/learning.md` to compare intent with observed outcomes, capture lessons,
and propose follow-up backlog changes. Record unknowns as unknown. For release
preparation include changes, dependencies, validation, recovery approach, and the
responsible human. This activity does not perform merge, deployment, or a Done
transition. The squad's configured done criteria guide the assessment.

Record the learning artifact, then advance context to completed. Publication of
findings uses the same Jira journal and reconciliation procedure. Create follow-up
issues only when explicitly requested, not merely because a suggestion exists.

## Pilot

Run one incomplete demand, one defined feature, and one small correction. Before
and after each, record timestamps for refinement-to-ready, critical questions
raised after implementation started, rework explicitly attributed to missing
requirements, and the squad's own assessment. Do not infer the cause of rework
from a reopened status alone. Compare similar work and show the sample size.

Use `tests/pilot-scenarios.md` from the plugin root for behavioral acceptance in
both hosts. The deterministic fixtures are not proof of a live Jira connection,
actual production outcomes, or cross-host agent behavior.
