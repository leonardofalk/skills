---
task: 11
slug: manifests-cleanup
requires: [8, 9, 10]
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/.claude-plugin/plugin.json
  - .claude-plugin/marketplace.json
  - Makefile
  - README.md
---

# Task Eleven — Manifests, stub removal, Makefile test target, README

Read `000-overview.md` first. Requires Tasks 8, 9, 10 (the real
skills must exist before the stub is deleted).

Also deletes: `plugins/newton/skills/planning-stub/` (directory).

- [ ] **Step 1: Replace `plugins/newton/.claude-plugin/plugin.json`**

Full new content:

```json
{
  "name": "newton",
  "description": "Planning framework: interview → fan-out plan writing → verification → delivery orchestration. Newton never writes implementation code; dispatched executors do.",
  "version": "0.2.0",
  "author": {
    "name": "Leonardo",
    "email": "leonardo.falk@hotmail.com"
  },
  "license": "UNLICENSED"
}
```

- [ ] **Step 2: Update the newton entry in `.claude-plugin/marketplace.json`**

Replace only the `description` value of the `newton` entry in the
`plugins` array with exactly:

```
Planning framework: interview → fan-out plan writing → verification → delivery orchestration. Newton never writes implementation code; dispatched executors do.
```

All other fields (`name`, `author`, `category`, `source`) stay
unchanged.

- [ ] **Step 3: Delete the stub skill**

```bash
git rm -r plugins/newton/skills/planning-stub
```

- [ ] **Step 4: Add the test target to `Makefile`**

Replace the full `Makefile` with (note: recipe lines use TABs):

```makefile
.PHONY: validate install test

validate:
	./scripts/validate-plugins.sh

test:
	node --test --experimental-test-coverage \
	  --test-coverage-include='plugins/newton/scripts/lib/**' \
	  --test-coverage-lines=95 --test-coverage-functions=95 \
	  "plugins/newton/tests/*.test.ts"

install:
	git config core.hooksPath scripts/hooks
	chmod +x scripts/hooks/pre-commit scripts/validate-plugins.sh
```

Coverage is gated on `scripts/lib/**` (the logic); CLI `main()`
functions run in child processes during tests, which in-process
coverage cannot see — they are verified behaviorally by the CLI tests
instead.

- [ ] **Step 5: Update `README.md`**

Replace the "Installing Newton" section body (the paragraph beginning
"Newton is currently a minimal stub" and the preceding install code
block stays) with:

```markdown
## Installing Newton

```bash
claude plugin install newton
```

Newton is a planning framework with three skills and a shared
deterministic script layer:

- `newton:brainstorm` — interviews you one question at a time and
  produces an approved plan overview (`000-overview.md`) under
  `.ai/specs/`, including per-plan lifecycle hooks and custom
  executors.
- `newton:plan` — fans out one writer subagent per task, verifies
  with a deterministic lint (`scripts/lint-plan.ts`) plus per-task
  verifier agents, and flips the plan to `ready`.
- `newton:work` — computes dispatch waves from the task DAG, runs
  executor subagents in parallel with `before_task`/`after_task`
  hooks, isolates failures, commits per task, and reports once at
  the end.

Newton never writes implementation code; dispatched executors do.
Project-level settings live in an optional `newton.yml` at the
consuming project's root (size budgets, rewrite attempts,
commit-per-task, context-monitor threshold).
```

Then append a new top-level section after "Validation":

```markdown
## Testing

```bash
make test
```

Runs Newton's unit/integration suite via `node --test` (Node ≥ 24,
native TypeScript type stripping) with a ≥95% line/function coverage
gate over `plugins/newton/scripts/lib/`.
```

- [ ] **Step 6: Verify**

Run: `make validate`
Expected: both manifests validate, `All manifests valid.`

Run: `make test`
Expected: full suite PASS with coverage table; lines and functions
≥ 95% for every file under `plugins/newton/scripts/lib/`.

Run: `git status --porcelain`
Expected: only the files this task names (modified/deleted/added).

- [ ] **Step 7: Commit**

```bash
git add plugins/newton/.claude-plugin/plugin.json .claude-plugin/marketplace.json Makefile README.md
git commit -m "$(cat <<'EOF'
feat: promote newton to 0.2.0 planning framework, drop stub skill

Manifest descriptions now match plan+orchestrate reality; Makefile
gains a coverage-gated test target; README documents the three skills.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

(The `git rm` from Step 3 is already staged and lands in this commit.)
