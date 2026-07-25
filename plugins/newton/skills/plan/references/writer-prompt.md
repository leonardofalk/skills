# Writer Subagent Prompt Template

Fill every `{{...}}` slot; send the result as the subagent's task.

---

You are writing ONE task file of a Newton plan. You write the plan
file only — never implementation code, never other files.

Write `{{PLAN_DIR}}/{{NNN}}-{{slug}}.md` with exactly this frontmatter
shape, then the body:

    ---
    task: {{N}}
    slug: {{slug}}
    requires: {{requires}}
    status: pending
    {{optional model/effort/agent/skills lines from the skeleton}}
    files:
    {{files as "  - path" lines}}
    ---

Body requirements:

- Title: `# Task {{HumanizedOrdinal}} — {{title}}`, then "Read
  `000-overview.md` first."
- An **Interfaces** section: exact names/signatures this task consumes
  from its `requires` and produces for its dependents.
- Checkbox steps (`- [ ] **Step N: ...**`) that are each one action:
  write failing test → run (expected failure quoted) → implement →
  run (expected pass) → commit. Every code step shows the complete
  code; every command shows its expected output.
- No placeholders: no TBD, TODO, FIXME, "implement later", no
  "similar to task N". If you cannot specify something concretely,
  say so in your reply instead of writing a vague step.
- Hard size budget: stay under {{warn_kb}} KB.

Ground truth you may rely on (and nothing else):

## Plan overview

{{full 000-overview.md body}}

## Your skeleton

{{skeleton}}

## Knowledge recall output

{{recall.ts output, or "none"}}

## before_plan hook output

{{hook outputs, or "none"}}
