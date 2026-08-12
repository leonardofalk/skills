---
task: 2
slug: init-skill
requires: [1]
status: done
files:
  - plugins/newton/skills/init/SKILL.md
  - plugins/newton/.claude-plugin/plugin.json
  - plugins/newton/.codex-plugin/plugin.json
---

# Task Second — Ship the `newton:init` skill and bump plugin manifests

Read `000-overview.md` first.

## Interfaces

**CLI invocation** (confirmed against `001-init-script.md`'s committed
`plugins/newton/scripts/init.ts`, not the overview's Architecture
mermaid — that diagram omits the stdin arrow, which turned out to be
a simplification, not the real contract):

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts
```

`init.ts`'s `main()` mirrors `session-start.ts`'s exact pattern: it
reads an optional JSON payload from stdin shaped `{ "cwd"?: string }`.
When `cwd` is a string it becomes `projectRoot`; on any missing or
unparsable stdin — including the no-piped-input invocation `SKILL.md`
below actually uses — it falls back to `process.cwd()` and never
throws. Confirmed safe for this skill's usage: with no piped input,
stdin ends immediately, `JSON.parse('')` throws inside `main()`'s own
`try/catch`, and `projectRoot` falls back to `process.cwd()` — no
hang, no crash, no behavior change needed in Step 1 below.

- Exit `0`: stdout is `${outcome.message}\n`, the human-readable
  report this skill relays to the user verbatim (what was created).
- Exit nonzero: stderr is `${outcome.message}\n`, the refusal message
  this skill relays to the user verbatim; per Decision 1 the only
  refusal case is `.newton/config.json` already existing, and nothing
  is written on that run.

**Exported symbols** from `plugins/newton/scripts/init.ts` (confirmed
committed in `001-init-script.md` — no longer a guess):

```ts
export interface InitOutcome {
  ok: boolean;
  message: string;
}
export function runInit(projectRoot: string): InitOutcome;
export function main(): Promise<number>;
```

`runInit` never throws on its documented success or refusal paths —
ordinary I/O failures (e.g. `EACCES`, `ENOSPC`) still propagate as
thrown exceptions, since `mkdirSync`/`writeFileSync` aren't
try/caught and `patchGitignore` rethrows any `readFileSync` error
other than `ENOENT`. On success it returns `{ ok: true, message }`;
`.newton/config.json` is always written, and `.gitignore` is
rewritten only if it was missing at least one of the two required
lines — otherwise it is correctly left untouched (a no-op, not a
failure). On refusal (`.newton/config.json` already exists) it
returns `{ ok: false, message }` and touches nothing — `message` is
always the exact refusal or success text `main()` then writes to
stderr/stdout as described above. `main()` is the thin CLI wrapper:
read stdin, call `runInit`, translate the outcome to
stdout/exit-`0` or stderr/exit-`1`.

Neither `SKILL.md` below nor any step in this task imports or calls
`runInit` directly — the skill only shells out to the CLI above, so
its own correctness depends only on the exit-code/stdout/stderr
contract stated above, not on the exported symbols' exact shape.
That contract is confirmed consistent with `SKILL.md`'s Process
section (Step 1 below): (a) the CLI requires no arguments and no
stdin — an optional `{cwd?: string}` payload exists but omitting it
is safe, per the fallback above; (b) exit `0` means "wrote something,
report on stdout"; (c) exit nonzero means "refused because
`.newton/config.json` already existed, report on stderr, nothing
written." All three hold — no revision to Step 1 is needed.

## Steps

- [ ] **Step 1: Create `plugins/newton/skills/init/SKILL.md`, verify with `npm run validate`, then commit**

  First confirm `npm run validate` actually inspects this file's
  frontmatter, by writing a deliberately broken draft. Create
  `plugins/newton/skills/init/SKILL.md`:

  ```markdown
  ---
  this is not: valid: yaml: at: all
    - broken
  ---
  broken body
  ```

  Run, from the project root:

  ```bash
  npm run validate
  ```

  Expected (exit 1 — quoted verbatim from a real run against this
  exact draft):

  ```
  > validate
  > node scripts/validate-marketplaces.ts

  Validating Claude marketplace manifest...
  Validating marketplace manifest: /home/leonardo/projects/ai-marketplace/.claude-plugin/marketplace.json

  ✔ Validation passed
  Validating Claude plugin: newton
  Validating plugin manifest: /home/leonardo/projects/ai-marketplace/plugins/newton/.claude-plugin/plugin.json

  Validating skill: /home/leonardo/projects/ai-marketplace/plugins/newton/skills/init/SKILL.md

  ✘ Found 1 error:

    ❯ frontmatter: YAML frontmatter failed to parse: YAML Parse error: Unexpected token. At runtime this skill loads with empty metadata (all frontmatter fields silently dropped).

  ✘ Validation failed
  ```

  Now overwrite `plugins/newton/skills/init/SKILL.md` in full with
  the real content:

  ```markdown
  ---
  name: init
  description: Use when a project has never run Newton before and needs a `.newton/config.json` and matching `.gitignore` entries created — runs one deterministic script that writes `defaultConfig()` verbatim and refuses loudly, touching nothing, if `.newton/config.json` already exists. Never merges into or edits an existing config.
  model: haiku
  effort: low
  allowed-tools: Read
  metadata:
    author: Leonardo <leonardo.falk@hotmail.com>
    created_at: 2026-07-27
    updated_at: 2026-07-27
  ---

  # Newton Init

  Bootstrap `.newton/config.json` and the matching `.gitignore` entries
  for a project that has never run Newton. One deterministic script
  call; no interview, no design decisions, no judgment calls.

  ## Process

  1. Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts` from the project
     root.
  2. Exit `0`: relay stdout verbatim — it reports exactly what this run
     created: `defaultConfig()` written to `.newton/config.json`, and
     the `.gitignore` lines it appended (or that they were already
     present).
  3. Exit nonzero: relay stderr verbatim. `.newton/config.json` already
     existing is the only refusal case — nothing was written on this
     run, not even `.gitignore`.

  ## Hard Gates

  - Never write or edit `.newton/config.json` or `.gitignore` yourself
    — `scripts/init.ts` is the only writer this skill triggers.
  - Never delete, rename, or hand-edit the existing `.newton/config.json`
    to force a clean run after a refusal. It exists to be hand-tuned;
    tell the user to edit it directly instead.
  ```

  Run again:

  ```bash
  npm run validate
  ```

  Expected (exit 0 — quoted verbatim from a real run against this
  exact file; skill validation is silent on pass, so the output is
  identical to a run with no skill problems at all):

  ```
  > validate
  > node scripts/validate-marketplaces.ts

  Validating Claude marketplace manifest...
  Validating marketplace manifest: /home/leonardo/projects/ai-marketplace/.claude-plugin/marketplace.json

  ✔ Validation passed
  Validating Claude plugin: newton
  Validating plugin manifest: /home/leonardo/projects/ai-marketplace/plugins/newton/.claude-plugin/plugin.json

  ✔ Validation passed
  Validating Codex marketplace manifest...
  All manifests valid.
  ```

  Commit:

  ```bash
  git add plugins/newton/skills/init/SKILL.md
  git commit -m "$(cat <<'EOF'
  feat: add newton:init skill

  Wraps scripts/init.ts: a haiku/low deterministic skill with no
  interview and no design decisions, per Decision 5.

  Co-authored-by: Claude Sonnet 5 <noreply@anthropic.com>
  EOF
  )"
  ```

- [ ] **Step 2: Bump both plugin manifests from `0.3.0` to `0.4.0`, verify the cross-manifest check with `npm run validate`, then commit**

  First prove `npm run validate` actually catches a Claude/Codex
  version mismatch — `scripts/validate-marketplaces.ts`'s
  `validateSharedMetadata` compares `claudeManifest.version` against
  `codexManifest.version` and errors when they differ. Edit only
  `plugins/newton/.claude-plugin/plugin.json`:

  Old:

  ```json
    "version": "0.3.0",
  ```

  New:

  ```json
    "version": "0.4.0",
  ```

  Everything else in the file stays byte-for-byte identical. Run:

  ```bash
  npm run validate
  ```

  Expected (exit 1 — quoted verbatim from a real run with only the
  Claude manifest bumped):

  ```
  > validate
  > node scripts/validate-marketplaces.ts

  Validating Claude marketplace manifest...
  Validating marketplace manifest: /home/leonardo/projects/ai-marketplace/.claude-plugin/marketplace.json

  ✔ Validation passed
  Validating Claude plugin: newton
  Validating plugin manifest: /home/leonardo/projects/ai-marketplace/plugins/newton/.claude-plugin/plugin.json

  ✔ Validation passed
  Validating Codex marketplace manifest...
  Codex marketplace validation failed:
  - plugins/newton version must match between Claude and Codex plugin manifests
  ```

  Now make the matching edit to
  `plugins/newton/.codex-plugin/plugin.json`:

  Old:

  ```json
    "version": "0.3.0",
  ```

  New:

  ```json
    "version": "0.4.0",
  ```

  Everything else in the file stays byte-for-byte identical. Run
  again:

  ```bash
  npm run validate
  ```

  Expected (exit 0 — quoted verbatim from a real run with both
  manifests at `0.4.0`):

  ```
  > validate
  > node scripts/validate-marketplaces.ts

  Validating Claude marketplace manifest...
  Validating marketplace manifest: /home/leonardo/projects/ai-marketplace/.claude-plugin/marketplace.json

  ✔ Validation passed
  Validating Claude plugin: newton
  Validating plugin manifest: /home/leonardo/projects/ai-marketplace/plugins/newton/.claude-plugin/plugin.json

  ✔ Validation passed
  Validating Codex marketplace manifest...
  All manifests valid.
  ```

  Commit:

  ```bash
  git add plugins/newton/.claude-plugin/plugin.json plugins/newton/.codex-plugin/plugin.json
  git commit -m "$(cat <<'EOF'
  chore: bump newton plugin to 0.4.0

  Ships the newton:init skill.

  Co-authored-by: Claude Sonnet 5 <noreply@anthropic.com>
  EOF
  )"
  ```
