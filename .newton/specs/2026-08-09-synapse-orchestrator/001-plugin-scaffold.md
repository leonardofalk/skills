---
task: 1
slug: plugin-scaffold
requires: []
status: done
model: haiku
effort: low
skills: []
files:
  - plugins/synapse/.claude-plugin/plugin.json
  - plugins/synapse/.codex-plugin/plugin.json
  - plugins/synapse/package.json
  - plugins/synapse/README.md
  - .claude-plugin/marketplace.json
  - .agents/plugins/marketplace.json
---

# Task One — Plugin scaffold

Read `000-overview.md` first.

## Interfaces

This task produces no code interfaces — it is scaffolding and manifests only. It fixes the directory layout and manifest field shape that every later task (002+) must build on top of without touching this task's files again, except where noted below.

**Directory layout this task creates:**

```
plugins/synapse/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   └── plugin.json
├── package.json
└── README.md
```

No `scripts/`, `skills/`, `tests/`, or `hooks/` directories are created by this task. Both `plugins/lgtm` and `plugins/newton` grew those directories only when a later task first wrote a real file into them (`scripts/lib/*.ts`, `skills/<name>/SKILL.md`, `tests/*.test.ts`) — this task follows the same precedent and creates nothing empty. Task 002 (`demand-source-contract`) is the first task expected to create `plugins/synapse/scripts/lib/`; task 006 (`intake-skill`) is the first task expected to create `plugins/synapse/skills/`.

**Manifest field contract downstream tasks must preserve:**

- `plugins/synapse/.claude-plugin/plugin.json` carries `name`, `description`, `version`, `author` (`{name, email}`), `license`. It intentionally has no `skills` field — Claude Code auto-discovers `./skills/` by convention once that directory exists, matching `plugins/lgtm/.claude-plugin/plugin.json` and `plugins/newton/.claude-plugin/plugin.json`, neither of which declares one either.
- `plugins/synapse/.codex-plugin/plugin.json` carries the same five fields plus `interface` (`displayName`, `shortDescription`, `longDescription`, `developerName`, `category`, `capabilities`, `defaultPrompt`). It does **not** declare `"skills": "./skills/"` yet, because `scripts/validate-marketplaces.ts`'s `validateContractPath` checks that any declared `skills` path exists on disk, and `plugins/synapse/skills/` does not exist until task 006 creates it. Task 006 must add `"skills": "./skills/"` to this file in the same commit that adds `plugins/synapse/skills/synapse-intake/SKILL.md` — that is the one scaffold-shape edit any downstream task is expected to make; no other task should need to touch these two `plugin.json` files.
- `name`, `version`, `description`, and `license` must stay byte-identical between `plugins/synapse/.claude-plugin/plugin.json` and `plugins/synapse/.codex-plugin/plugin.json` — `validateSharedMetadata` in `scripts/validate-marketplaces.ts` fails the build otherwise. Any future edit to one of these four fields in either file must be mirrored in the other.
- The Codex marketplace entry's `category` (`.agents/plugins/marketplace.json`) must stay equal to `plugins/synapse/.codex-plugin/plugin.json`'s `interface.category` (`"Productivity"`) — `validatePluginCoverage` enforces this pairing.
- The two root marketplace files use different shapes for the same plugin: `.claude-plugin/marketplace.json` uses a lowercase `"category": "productivity"` string and a bare `"source": "./plugins/synapse"` string; `.agents/plugins/marketplace.json` uses `"category": "Productivity"` and a `"source": {"source": "local", "path": "./plugins/synapse"}` object. Do not conflate the two shapes when either file is touched again.

## Steps

- [ ] **Step 1: Create the plugin's manifest directories**

  Run from the repo root (`/home/leonardo/projects/skills`):

  ```bash
  mkdir -p plugins/synapse/.claude-plugin plugins/synapse/.codex-plugin
  ```

  Expected output: nothing is printed (successful `mkdir -p` is silent). Verify with `ls plugins/synapse` — it must show `.claude-plugin` and `.codex-plugin`.

- [ ] **Step 2: Write `plugins/synapse/.claude-plugin/plugin.json`**

  Write this exact content:

  ```json
  {
    "name": "synapse",
    "description": "Autonomous demand-to-PR orchestrator: intake a GitHub issue or ad-hoc request, brainstorm and delegate the build to Newton, open a non-draft PR, and run a bounded two-agent self-review loop before human merge.",
    "version": "0.1.0",
    "author": {
      "name": "Leonardo",
      "email": "leonardo.falk@hotmail.com"
    },
    "license": "UNLICENSED"
  }
  ```

- [ ] **Step 3: Write `plugins/synapse/.codex-plugin/plugin.json`**

  Write this exact content:

  ```json
  {
    "name": "synapse",
    "description": "Autonomous demand-to-PR orchestrator: intake a GitHub issue or ad-hoc request, brainstorm and delegate the build to Newton, open a non-draft PR, and run a bounded two-agent self-review loop before human merge.",
    "version": "0.1.0",
    "author": {
      "name": "Leonardo",
      "email": "leonardo.falk@hotmail.com"
    },
    "license": "UNLICENSED",
    "interface": {
      "displayName": "Synapse",
      "shortDescription": "Autonomous demand-to-PR orchestrator built on Newton.",
      "longDescription": "Takes a GitHub issue or ad-hoc demand through intake, brainstorm, and build (delegated to Newton), then opens a non-draft PR and runs a bounded two-agent self-review loop. Escalates to a human when a finding means the wrong thing was built rather than the thing built wrong. Merging always stays human, backstopped by the branch-protection review requirements Synapse verifies before running autonomously.",
      "developerName": "Leonardo",
      "category": "Productivity",
      "capabilities": ["Interactive", "Write"],
      "defaultPrompt": [
        "Take this GitHub issue from intake to a reviewed PR with Synapse.",
        "Run Synapse end-to-end on this demand.",
        "Ship this change through Synapse's intake, brainstorm, build, review loop."
      ]
    }
  }
  ```

- [ ] **Step 4: Write `plugins/synapse/package.json`**

  Write this exact content:

  ```json
  {
    "name": "synapse-plugin-scripts",
    "private": true,
    "type": "module"
  }
  ```

- [ ] **Step 5: Write `plugins/synapse/README.md`**

  Write this exact content:

  ```markdown
  # Synapse

  Synapse is an autonomous demand-to-PR orchestrator built on top of Newton. It takes a GitHub issue or an ad-hoc request through intake and brainstorming, delegates the build to `newton:work`, opens a non-draft GitHub pull request, and runs a bounded, non-interactive two-agent self-review loop on that PR.

  ## Usage

  Invoke it with the `/synapse:run` slash command from a Claude Code or Codex session. When the self-review clears, Synapse hands the PR off for human merge. When it does not clear, Synapse loops back into `newton:work` (bounded) to address the finding, or escalates to a human when the finding means the wrong thing was built rather than the thing being built wrong. Merging is always a human action, backstopped by the branch-protection review requirements Synapse verifies are configured before it runs autonomously.
  ```

- [ ] **Step 6: Register `synapse` in `.claude-plugin/marketplace.json`**

  In `/home/leonardo/projects/skills/.claude-plugin/marketplace.json`, find the `lgtm` entry, which currently ends the `plugins` array:

  ```json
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

  Replace it with (adds a `synapse` entry after `lgtm`, closing the array and object exactly as before):

  ```json
      {
        "name": "lgtm",
        "description": "Review GitHub PRs using five parallel agents scoring against spec, security, quality, patterns, performance — computes deterministic confidence score and submits atomic review.",
        "author": {
          "name": "Leonardo",
          "email": "leonardo.falk@hotmail.com"
        },
        "category": "productivity",
        "source": "./plugins/lgtm"
      },
      {
        "name": "synapse",
        "description": "Autonomous demand-to-PR orchestrator: intake a GitHub issue or ad-hoc request, brainstorm and delegate the build to Newton, open a non-draft PR, and run a bounded two-agent self-review loop before human merge.",
        "author": {
          "name": "Leonardo",
          "email": "leonardo.falk@hotmail.com"
        },
        "category": "productivity",
        "source": "./plugins/synapse"
      }
    ]
  }
  ```

- [ ] **Step 7: Register `synapse` in `.agents/plugins/marketplace.json`**

  In `/home/leonardo/projects/skills/.agents/plugins/marketplace.json`, find the `lgtm` entry, which currently ends the `plugins` array:

  ```json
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

  Replace it with (adds a `synapse` entry after `lgtm`, closing the array and object exactly as before):

  ```json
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
      },
      {
        "name": "synapse",
        "source": {
          "source": "local",
          "path": "./plugins/synapse"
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

- [ ] **Step 8: Run `npm run validate` at the repo root and confirm it passes**

  ```bash
  cd /home/leonardo/projects/skills
  npm run validate
  ```

  Expected output (exit code `0`):

  ```
  > validate
  > node scripts/validate-marketplaces.ts

  Validating Claude marketplace manifest...
  Validating marketplace manifest: /home/leonardo/projects/skills/.claude-plugin/marketplace.json

  ✔ Validation passed
  Validating Claude plugin: lgtm
  Validating plugin manifest: /home/leonardo/projects/skills/plugins/lgtm/.claude-plugin/plugin.json

  ✔ Validation passed
  Validating Claude plugin: newton
  Validating plugin manifest: /home/leonardo/projects/skills/plugins/newton/.claude-plugin/plugin.json

  ✔ Validation passed
  Validating Claude plugin: synapse
  Validating plugin manifest: /home/leonardo/projects/skills/plugins/synapse/.claude-plugin/plugin.json

  ✔ Validation passed
  Validating Codex marketplace manifest...
  All manifests valid.
  ```

  Note: if `npm` on this machine's `PATH` does not resolve to a POSIX `npm` (verified locally: it can resolve to a Windows `npm` shim under `/mnt/c/...` that fails with `Cannot find module '...\scripts\validate-marketplaces.ts'` when invoked from WSL), run `node scripts/validate-marketplaces.ts` directly instead — it is the exact command the `validate` script runs, and produces the same output shown above minus the `> validate` / `> node ...` banner lines. This was verified end-to-end against a scratch copy of this repo with the `synapse` plugin and both marketplace entries from Steps 2–7 added: the script printed the output above and exited `0`.
