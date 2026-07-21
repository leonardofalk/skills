---
task: 3
slug: brainstorm-capture
requires: [1]
status: pending
model: sonnet
effort: low
files:
  - plugins/newton/skills/brainstorm/SKILL.md
  - plugins/newton/skills/brainstorm/references/interview-guide.md
---

# Task Three — capture prerequisites during the brainstorm interview

Read `000-overview.md` first (Decision 2 — exact folder name, picker
not free recall). Requires Task 1 (the field this prose describes
must actually exist). Prose-only, no code, no tests — mirrors exactly
how hooks are already captured today (`SKILL.md` step 4,
`interview-guide.md`'s "Hook capture questions" section).

- [ ] **Step 1: Edit `plugins/newton/skills/brainstorm/SKILL.md`**

In step 4 ("Capture Newton-specific decisions"), add a fourth bullet
after the existing three (`lifecycle hooks`, `custom executors`,
`per-task model:/effort: hints`):

```markdown
   - **prerequisite plans**: does this plan depend on another plan
     being fully `done` before `newton:work` can deliver it? List
     `.ai/specs/*/` directories as a picker rather than asking the
     user to recall exact folder names. Record each as an exact
     folder name in `prerequisites:` — never the `plan:` slug, which
     isn't guaranteed unique. This only gates `newton:work`'s entry,
     never `newton:plan`.
```

In step 6 ("Write the overview"), the sentence about frontmatter
currently reads:

```markdown
Frontmatter: `plan`, `created`, `status: draft`,
   `tasks: <N>`, and `hooks:` when any were captured. Body: goal,
```

Change it to:

```markdown
Frontmatter: `plan`, `created`, `status: draft`,
   `tasks: <N>`, `hooks:` when any were captured, and
   `prerequisites:` when any were captured. Body: goal,
```

- [ ] **Step 2: Edit `plugins/newton/skills/brainstorm/references/interview-guide.md`**

In the "Design-tree walk" section, item 5 currently reads:

```markdown
5. Customization: hooks, custom executors, model/effort hints.
```

Change it to:

```markdown
5. Customization: hooks, custom executors, model/effort hints,
   prerequisite plans.
```

Add a new section immediately after "## Hook capture questions" (the
last section in the file):

```markdown

## Prerequisite capture questions

- "Does this plan depend on another plan being fully finished first?"
  List `.ai/specs/*/` for the user to pick from rather than asking
  them to recall a folder name.
- Record the exact folder name, not the plan slug — folder names are
  unique by construction (the filesystem enforces it), slugs are not.
- This only gates `newton:work`'s entry, never `newton:plan` —
  authoring a dependent plan's tasks doesn't require its prerequisite
  to be finished yet.
```

- [ ] **Step 3: Verify the manifests still validate**

Run: `make validate`
Expected: `✔ Validation passed` — SKILL.md frontmatter is untouched by
this task, only body prose changed, so this is a sanity check that
nothing was accidentally broken.

- [ ] **Step 4: Commit**

```bash
git add plugins/newton/skills/brainstorm/SKILL.md plugins/newton/skills/brainstorm/references/interview-guide.md
git commit -m "$(cat <<'EOF'
docs: capture prerequisite plans during the brainstorm interview

Mirrors the existing hook-capture pattern: one more interview
question, a picker over .ai/specs/* instead of free recall, recorded
as an exact folder name in the new prerequisites: field.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
