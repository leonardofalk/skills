---
task: 2
slug: plugin-scaffold
requires: []
status: done
model: haiku
effort: low
files:
  - plugins/lgtm/.claude-plugin/plugin.json
  - plugins/lgtm/.codex-plugin/plugin.json
  - plugins/lgtm/package.json
  - plugins/lgtm/README.md
  - .claude-plugin/marketplace.json
  - .agents/plugins/marketplace.json
  - package.json
---

# Task Two — Plugin Scaffold

Read `000-overview.md` first.

## Interfaces

This task scaffolds the `lgtm` plugin's manifests and marketplace registrations. Dependents rely on these paths and the shared metadata:

- **Claude manifest:** `plugins/lgtm/.claude-plugin/plugin.json` — defines `name: "lgtm"`, version `0.1.0`, shared metadata (description, author, license)
- **Codex manifest:** `plugins/lgtm/.codex-plugin/plugin.json` — mirrors Claude fields plus Codex-only `interface` block (displayName, shortDescription, longDescription, developerName, category, capabilities, defaultPrompt)
- **Package:** `plugins/lgtm/package.json` — private module; `"type": "module"` required for TypeScript type stripping in node --test
- **Claude marketplace:** `.claude-plugin/marketplace.json` — registers `lgtm` plugin entry
- **Codex marketplace:** `.agents/plugins/marketplace.json` — registers `lgtm` plugin entry
- **Root package.json:** `scripts.test` and `scripts.test` coverage glob — must cover all plugins (`plugins/*/`), not just newton, so lgtm's tests run and 95% coverage gate applies

## Steps

- [ ] **Step 1: Create `plugins/lgtm/.claude-plugin/plugin.json`**

Create the Claude plugin manifest with name, version, description, author, and license fields. Mirror the structure of `plugins/newton/.claude-plugin/plugin.json`.

```json
{
  "name": "lgtm",
  "description": "Review GitHub PRs using five parallel agents scoring against spec, security, quality, patterns, performance — computes deterministic confidence score and submits atomic review.",
  "version": "0.1.0",
  "author": {
    "name": "Leonardo",
    "email": "leonardo.falk@hotmail.com"
  },
  "license": "UNLICENSED"
}
```

Run validation to confirm:
```bash
npm run validate
```

`lgtm` is not registered in either marketplace yet, so the run fails once it reaches the new plugin. Expected output:
```
Validating Claude marketplace manifest...
Validating Claude plugin: lgtm
Validating Claude plugin: newton
missing plugins/lgtm/.codex-plugin/plugin.json
```

- [ ] **Step 2: Create `plugins/lgtm/.codex-plugin/plugin.json`**

Create the Codex plugin manifest with shared metadata (matching Claude exactly) plus the required Codex-specific `interface` block. The validator enforces a strict contract — see `scripts/validate-marketplaces.ts` lines 297–377 for the complete `interface` schema.

Required interface fields (lines 326–350): displayName, shortDescription, longDescription, developerName, category (all non-empty strings), capabilities (array of non-empty strings), and defaultPrompt (1–3 strings, each ≤128 chars). Also add a `skills` field, mirroring `plugins/newton/.codex-plugin/plugin.json`'s contract-path shape but pointing at this plugin's own skill file.

```json
{
  "name": "lgtm",
  "description": "Review GitHub PRs using five parallel agents scoring against spec, security, quality, patterns, performance — computes deterministic confidence score and submits atomic review.",
  "version": "0.1.0",
  "author": {
    "name": "Leonardo",
    "email": "leonardo.falk@hotmail.com"
  },
  "license": "UNLICENSED",
  "skills": "./skills/",
  "interface": {
    "displayName": "LGTM",
    "shortDescription": "Deterministic GitHub PR review using parallel agents.",
    "longDescription": "Scores PRs against spec, security, quality, patterns, and performance using five parallel criterion agents. Submits atomic review carrying line-anchored inline comments and approval verdict based on score and critical/high findings.",
    "developerName": "Leonardo",
    "category": "Productivity",
    "capabilities": ["Interactive", "Write"],
    "defaultPrompt": [
      "Review this GitHub PR using LGTM.",
      "Score the PR and submit a review.",
      "Check if the PR meets spec and quality gates."
    ]
  }
}
```

Run validation:
```bash
npm run validate
```

The Codex manifest now exists, but `lgtm` still has no marketplace entry. Expected output:
```
Validating Claude marketplace manifest...
Validating Claude plugin: lgtm
Validating Claude plugin: newton
missing Claude marketplace entry for plugin lgtm
```

- [ ] **Step 3: Create `plugins/lgtm/package.json`**

Create the plugin's package.json as a private module with `"type": "module"` to support Node's TypeScript type stripping. Mirror `plugins/newton/package.json`.

```json
{
  "name": "lgtm-plugin-scripts",
  "private": true,
  "type": "module"
}
```

No validation step here — this is a module metadata file only.

- [ ] **Step 4: Register lgtm in `.claude-plugin/marketplace.json`**

Add an entry for `lgtm` to the Claude marketplace. Match the shape of the existing `newton` entry. The file currently has one plugin entry; add a second one after it, maintaining the array structure.

Read the current file and add the lgtm entry:

```json
{
  "$schema": "https://anthropic.com/claude-code/marketplace.schema.json",
  "name": "skills",
  "description": "Leonardo's personal Claude Code plugin marketplace",
  "owner": {
    "name": "Leonardo",
    "email": "leonardo.falk@hotmail.com"
  },
  "plugins": [
    {
      "name": "newton",
      "description": "Planning framework: interview → fan-out plan writing → verification → delivery orchestration. Newton never writes implementation code; dispatched executors do. Includes a knowledge-retrieval MCP server (newton-knowledge) grounding brainstorm/plan in indexed repo code, docs, and prior plans.",
      "author": {
        "name": "Leonardo",
        "email": "leonardo.falk@hotmail.com"
      },
      "category": "productivity",
      "source": "./plugins/newton"
    },
    {
      "name": "lgtm",
      "description": "Review GitHub PRs using five parallel agents scoring against spec, security, quality, patterns, performance — computes deterministic confidence score and submits atomic review.",
      "author": {
        "name": "Leonardo",
        "email": "leonardo.falk@hotmail.com"
      },
      "category": "productivity",
      "source": "./plugins/lgtm"
    }
  ]
}
```

Run validation:
```bash
npm run validate
```

`lgtm` is now registered in the Claude marketplace, but the Codex marketplace entry (Step 5) does not exist yet. Expected output:
```
Validating Claude marketplace manifest...
Validating Claude plugin: lgtm
Validating Claude plugin: newton
missing Codex marketplace entry for plugin lgtm
```

- [ ] **Step 5: Register lgtm in `.agents/plugins/marketplace.json`**

Add an entry for `lgtm` to the Codex marketplace. The validator (lines 179–227) enforces strict structure: `name`, `source` (object with `source: "local"` and `path: "./plugins/lgtm"`), `policy` (object with `installation` and `authentication` fields), and `category`. Match the shape and policies of the newton entry.

```json
{
  "name": "skills",
  "interface": {
    "displayName": "Skills"
  },
  "plugins": [
    {
      "name": "newton",
      "source": {
        "source": "local",
        "path": "./plugins/newton"
      },
      "policy": {
        "installation": "AVAILABLE",
        "authentication": "ON_INSTALL"
      },
      "category": "Productivity"
    },
    {
      "name": "lgtm",
      "source": {
        "source": "local",
        "path": "./plugins/lgtm"
      },
      "policy": {
        "installation": "AVAILABLE",
        "authentication": "ON_INSTALL"
      },
      "category": "Productivity"
    }
  ]
}
```

Run validation:
```bash
npm run validate
```

This creates the last artifact this task is missing, so validation now passes cleanly. Expected output:
```
Validating Claude marketplace manifest...
Validating Claude plugin: lgtm
Validating Claude plugin: newton
Validating Codex marketplace manifest...
All manifests valid.
```

- [ ] **Step 6: Update root `package.json` to widen test coverage to all plugins**

The current root package.json hard-codes Newton paths in both `scripts.test` and coverage globs (see lines 6 of the current file):

```bash
"test": "node --test --experimental-test-coverage --test-coverage-include='plugins/newton/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 \"plugins/newton/tests/*.test.ts\"",
```

This must be widened to cover every plugin (`plugins/*/...`), not just newton. Without this change, lgtm's tests will never run and the 95% coverage gate will not apply to it.

Update the file to:

```json
{
  "name": "skills",
  "type": "module",
  "scripts": {
    "validate": "node scripts/validate-marketplaces.ts",
    "test": "node --test --experimental-test-coverage --test-coverage-include='plugins/*/scripts/lib/**' --test-coverage-lines=95 --test-coverage-functions=95 \"plugins/*/tests/*.test.ts\"",
    "hooks": "git config core.hooksPath scripts/hooks && chmod +x scripts/hooks/pre-commit"
  },
  "devDependencies": {
    "@tsconfig/node-ts": "^23.6.4",
    "@tsconfig/node26": "^26.0.0",
    "@types/node": "^26.1.1"
  }
}
```

Changes:
- `--test-coverage-include='plugins/*/scripts/lib/**'` — from `plugins/newton/scripts/lib/**`
- `\"plugins/*/tests/*.test.ts\"` — from `\"plugins/newton/tests/*.test.ts\"`

Run validation:
```bash
npm run validate
```

Expected output: "All manifests valid." with no errors.

- [ ] **Step 7: Create `plugins/lgtm/README.md`**

Write the plugin's user-facing README:

```markdown
# LGTM

LGTM reviews GitHub pull requests by fanning out five parallel scoring agents — spec, security, quality, patterns, and performance — then combining their scores into one deterministic confidence score.

## Usage

Invoke it with the `/lgtm:review` slash command from a Claude Code or Codex session while a PR is open. LGTM submits a single atomic review carrying line-anchored inline comments and an approval verdict, rather than piecemeal comments.
```

No validation step here — this is documentation only and is not checked by `scripts/validate-marketplaces.ts`.

- [ ] **Step 8: Hand off files for staging**

This task's executor does not run git commands. Once Steps 1–7 are complete and `npm run validate` passes cleanly, the orchestrator stages exactly the files listed in this task's frontmatter:

- `plugins/lgtm/.claude-plugin/plugin.json`
- `plugins/lgtm/.codex-plugin/plugin.json`
- `plugins/lgtm/package.json`
- `plugins/lgtm/README.md`
- `.claude-plugin/marketplace.json`
- `.agents/plugins/marketplace.json`
- `package.json`

---

## Verification

After all steps, run the full validation suite:

```bash
npm run validate
```

Expected output:
```
Validating Claude marketplace manifest...
Validating Claude plugin: lgtm
Validating Claude plugin: newton
Validating Codex marketplace manifest...
All manifests valid.
```

Once complete, `npm run test` will discover and run tests in both `plugins/newton/tests/` and `plugins/lgtm/tests/` with coverage gating applied to both. This unblocks task 003 (gh-preflight) and all downstream tasks.
