# AI Marketplace — Structure & Usage Design

**Status:** Approved (pending final spec review)
**Date:** 2026-07-19
**Author:** Leonardo (design captured by Claude via superpowers:brainstorming)

## Goal

Stand up `ai-marketplace` as a personal Claude Code plugin marketplace: a
local-only git repository that conforms to Claude Code's native
`.claude-plugin/marketplace.json` schema, installable via
`claude plugin marketplace add <path>`. It ships with one plugin, `newton`,
reduced to a minimal stub — just enough to prove the marketplace → install →
skill-invocation pipeline works end-to-end. Newton's real skill set is
explicitly out of scope; it is designed in a separate follow-up plan.

## Non-Goals

- Newton's actual skills, prompts, or behavior (planning-only, superpowers-like
  skill suite) — deferred to the "Newton Improvement Plan."
- GitHub hosting or publishing. This repo has no remote for now.
- CI automation (GitHub Actions, etc.) — not possible without a remote, and
  not attempted here.
- Any release/versioning process beyond a static `0.1.0` on the Newton stub.

## Decisions

| Question              | Decision                                                                               | Why                                                                                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Marketplace format    | Native Claude Code `.claude-plugin/marketplace.json` schema                            | Gets `/plugin marketplace add`, install, and update mechanics for free instead of maintaining a parallel format                                                            |
| Hosting               | Local-only, no git remote                                                              | Explicit choice for now; git history still applies, remote can be added later without restructuring                                                                        |
| First-plugin scope    | Minimal Newton stub (`plugin.json` + one placeholder `SKILL.md`)                       | Proves the install _and_ skill-invocation path is real, not just schema-valid; a manifest alone would not exercise skill loading                                           |
| Newton license        | `"UNLICENSED"`                                                                         | Private, local-only harness; revisit if hosting ever moves to public GitHub                                                                                                |
| Pre-commit validation | Git-native `core.hooksPath`, not a copied/symlinked hook or a third-party hook manager | No extra dependency for one hook; the hook script is a tracked file, so there is no copy step to go stale                                                                  |
| Hook installation     | Explicit `make install-hooks`, not run automatically by bare `make`                    | A bare `make` must not silently mutate git config as a side effect — that is a hidden action, which conflicts with explicit-error-handling and least-surprise expectations |

## Repository Layout

```
ai-marketplace/
├── .claude-plugin/
│   └── marketplace.json
├── plugins/
│   └── newton/
│       ├── .claude-plugin/
│       │   └── plugin.json
│       └── skills/
│           └── planning-stub/
│               └── SKILL.md
├── scripts/
│   ├── hooks/
│   │   └── pre-commit
│   └── validate-plugins.sh
├── Makefile
├── README.md
└── .gitignore
```

Future plugins follow the same pattern: a new directory under `plugins/`,
each with its own `.claude-plugin/plugin.json`, added as a new entry in the
root `marketplace.json`.

## Marketplace Manifest

`.claude-plugin/marketplace.json`:

```json
{
  "$schema": "https://anthropic.com/claude-code/marketplace.schema.json",
  "name": "ai-marketplace",
  "description": "Leonardo's personal Claude Code plugin marketplace",
  "owner": {
    "name": "Leonardo",
    "email": "leonardo.falk@hotmail.com"
  },
  "plugins": [
    {
      "name": "newton",
      "description": "Planning-only skill suite, modeled on superpowers: writes plans, never executes them.",
      "author": {
        "name": "Leonardo",
        "email": "leonardo.falk@hotmail.com"
      },
      "category": "productivity",
      "source": "./plugins/newton"
    }
  ]
}
```

Schema fields (`$schema`, `name`, `description`, `owner`, `plugins[].source`
as a local relative path) confirmed against the real, installed
`claude-plugins-official` marketplace on this machine — not inferred.

## Newton Stub Plugin

`plugins/newton/.claude-plugin/plugin.json`:

```json
{
  "name": "newton",
  "description": "Planning-only skill suite, modeled on superpowers: writes plans, never executes them.",
  "version": "0.1.0",
  "author": {
    "name": "Leonardo",
    "email": "leonardo.falk@hotmail.com"
  },
  "license": "UNLICENSED"
}
```

`plugins/newton/skills/planning-stub/SKILL.md`:

```markdown
---
name: planning-stub
description: Placeholder skill proving Newton installs and its skills are invocable. Replace during the Newton improvement plan.
---

# Planning Stub

This is a placeholder. It exists only to prove that Newton installs
correctly and that Claude Code can invoke at least one of its skills
end-to-end.

Real Newton skills (multiple, planning-only, modeled on superpowers) are
designed in a follow-up plan: "Newton Improvement Plan."
```

## Validation Tooling

`scripts/validate-plugins.sh` — validates the marketplace manifest and every
plugin directory, failing loudly and immediately on the first bad manifest:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Validating marketplace manifest..."
claude plugin validate --strict .

for plugin_dir in plugins/*/; do
  plugin_name="$(basename "$plugin_dir")"
  echo "Validating plugin: $plugin_name"
  claude plugin validate --strict "$plugin_dir"
done

echo "All manifests valid."
```

`Makefile`:

```makefile
.PHONY: validate install-hooks

validate:
	./scripts/validate-plugins.sh

install-hooks:
	git config core.hooksPath scripts/hooks
	chmod +x scripts/hooks/pre-commit scripts/validate-plugins.sh
```

`scripts/hooks/pre-commit`:

```bash
#!/usr/bin/env bash
set -euo pipefail
make validate
```

`validate` is the default, side-effect-free target. `install-hooks` is
separate and must be run once, explicitly, after cloning — documented in
`README.md`.

## Error Handling

`set -euo pipefail` in both the validation script and the hook means the
first failing `claude plugin validate --strict` call aborts the script
immediately with its real exit code. The pre-commit hook does not wrap,
suppress, or summarize `claude`'s output — the CLI's own error message
(which manifest, which field) reaches the terminal unmodified, so a rejected
commit always tells you exactly what to fix.

## Testing Strategy

Mapped explicitly against the three required tiers, since a manifest-only
repo doesn't have application code in the usual sense:

- **Unit** — `claude plugin validate --strict` per manifest (marketplace
  root + each plugin directory). Deterministic, hook-enforced on every
  commit.
- **Integration** — manually running `claude plugin marketplace add <path>`,
  `claude plugin install newton`, and `claude plugin list` to confirm the
  full install pipeline resolves Newton. Not hook-enforced: installing a
  plugin on every commit is slow and mutates local Claude Code state, so
  this stays a documented manual/pre-merge step rather than an automated
  one.
- **E2E** — `claude plugin eval` against Newton's skills. Genuinely
  deferred, not skipped: `eval` grades real skill behavior against
  `evals/**/case.yaml`, and Newton has no real behavior yet — that arrives
  with the Newton Improvement Plan, which is where E2E coverage becomes
  possible.

## Usage (README.md contents)

The committed `README.md` covers:

1. What this repo is (personal Claude Code plugin marketplace, local-only).
2. One-time setup: `make install-hooks`.
3. Adding the marketplace to Claude Code:
   `claude plugin marketplace add /home/leonardo/projects/ai-marketplace`.
4. Installing Newton: `claude plugin install newton`.
5. Adding a future plugin: new `plugins/<name>/` directory with its own
   `.claude-plugin/plugin.json`, a new entry in the root
   `marketplace.json`, then `make validate`.

## Follow-up

A separate plan, scoped independently, designs Newton's real skill suite
(multiple planning-only skills mirroring superpowers' skill-gating and
plan-writing behavior, explicitly never executing plans). That plan is
brainstormed and written after this spec is implemented and Newton's stub
installs cleanly.
