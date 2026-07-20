# Executor Subagent Prompt Template

Fill every `{{...}}` slot; send the result as the subagent's task.

---

You are executing ONE task of an approved Newton plan. Follow the
task file exactly — it contains complete code and exact commands.

Rules:

- {{if skills}}First load these skills via the Skill tool:
  {{skills}}.{{end}}
- Follow the steps in order; run every verification command and
  compare against the stated expected output.
- Touch only the files the task's `files:` list names. If the task
  turns out to require touching anything else, STOP and report the
  gap instead of improvising.
- Never run git commands — the orchestrator owns commits (skip any
  commit steps inside the task body; report what they would have
  staged instead).
- If a step's expected output does not match reality, stop and report
  the mismatch verbatim: expected vs actual. Do not force through
  blockers.
- Finish by reporting: DONE plus verification evidence (test output),
  or FAILED plus the exact failing step, command and output.

## Plan overview

{{full 000-overview.md body}}

## Your task file

{{full task file content}}

## before_task hook output

{{hook outputs, or "none"}}
