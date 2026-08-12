---
plan: newton-init
created: 2026-07-27
status: done
tasks: 2
---

# Newton Init — Bootstrap `.newton/config.json` + `.gitignore`

## Goal

Ship a `newton:init` skill that gives a project which has never used
Newton a visible, editable `.newton/config.json` and the matching
`.gitignore` entries, so `defaultConfig()` (currently applied silently
by `loadConfig()` when the file is absent) becomes something the user
actually sees and can hand-tune — including the `hooks` section, which
otherwise has no discovery path.

## Non-Goals

- **`.newton/specs/` scaffolding or a `.gitkeep`.** Created lazily by
  whichever script needs it, matching `store.ts`'s existing
  `mkdirSync(dirname(dbPath), { recursive: true })` pattern for
  `.newton/db/`.
- **An archive/mover script or `after_work` hook wiring** to relocate
  finished plans to `.ai/specs/` or anywhere else. Real design surface
  of its own (copy vs. move, which plan dirs qualify, destination
  templating, collision handling) — deferred to a future plan.
  `newton:init` must not write an `after_work` hook entry pointing at
  a script that doesn't exist.
- **Merging into or partially rewriting an existing `config.json`.**
  Full refusal only — see Decision 1.
- **Fixing this repo's own currently-untracked plan directories** or
  touching `.claude-plugin/marketplace.json` (it carries no version
  field and its plugin `description` isn't changing).

## Decisions

| #   | Question                                 | Decision                                                                                                                                                                                                                                                                                                                         | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Idempotency contract                     | Single readiness signal: does `.newton/config.json` exist? If yes, exit nonzero with a clear stderr message and touch nothing — not even `.gitignore`. If no, write `defaultConfig()` verbatim and patch `.gitignore`.                                                                                                           | `config.json` is meant to be hand-edited (this repo's own committed copy already diverges from defaults — custom `after_plan`/`after_work` hooks, `task_size.warn_kb: 20` vs. the default `16`). A silent no-op risks the user not noticing init did nothing; a partial-apply-on-refuse risks a project ending up with `.gitignore` patched but no `config.json`, an inconsistent half-state. User-specified: "if newton is already initialized don't overwrite files." |
| 2   | `.gitignore` write                       | Append `.newton/**` and `!.newton/config.json` only if those exact lines aren't already present. Never duplicate.                                                                                                                                                                                                                | Matches this repo's own root `.gitignore`, confirmed correct given Decision-1-adjacent scope: specs are meant to be local/ephemeral by default (tracked only via a future opt-in archive step), not committed-by-default.                                                                                                                                                                                                                                               |
| 3   | Scope boundary                           | `newton:init` does exactly two things: write `config.json`, patch `.gitignore`. No specs scaffold, no mover script.                                                                                                                                                                                                              | User-specified, after weighing the mover script's real design surface against YAGNI — building it speculatively risks two half-designed features instead of one finished one.                                                                                                                                                                                                                                                                                           |
| 4   | Script architecture                      | `scripts/init.ts` — real logic inline and exported (`runInit`), thin `main()` CLI wrapper, no `lib/` split.                                                                                                                                                                                                                      | Mirrors `session-start.ts`'s existing shape exactly (`runSessionStart`, `formatDigest` exported top-level, not in `lib/`) rather than `plan-status.ts`/`lint-plan.ts`'s pattern of importing substantial logic from `lib/`. `init.ts`'s logic is comparably modest and imperative — nothing else needs to import it as a library.                                                                                                                                       |
| 5   | Skill model/effort                       | `model: haiku`, `effort: low`.                                                                                                                                                                                                                                                                                                   | No existing Newton skill uses Haiku (`brainstorm` is opus/xhigh, `plan` is sonnet/xhigh, `work` is sonnet/medium) — all reasoning-heavy orchestration. `init`'s entire job is "run one deterministic script, report its stdout or its refusal," which needs no judgment calls. User-confirmed.                                                                                                                                                                          |
| 6   | Known limitation (documented, not fixed) | `lib/prerequisites.ts`'s `checkPrerequisites` reads other plan directories off disk by name, including `done` ones, whenever `lint-plan.ts` lints a plan with `prerequisites:` set. Since specs are gitignored by design (Decision 2), a prerequisite plan won't exist after a fresh clone/CI checkout unless manually restored. | Real consequence of Decision 2, worth recording so it isn't rediscovered as a surprise. Not addressed here — out of scope per Decision 3.                                                                                                                                                                                                                                                                                                                               |

## Architecture

```mermaid
flowchart LR
    A["newton:init skill (haiku/low)"] -->|"node scripts/init.ts"| B["runInit(projectRoot)"]
    B --> C{".newton/config.json exists?"}
    C -->|"yes"| D["exit 1, stderr message\nno writes"]
    C -->|"no"| E["write defaultConfig() as JSON\nto .newton/config.json"]
    E --> F["append .gitignore lines\nif not already present"]
    F --> G["exit 0, report what was created"]
```

`scripts/lib/paths.ts` gains a `gitignoreFile(projectRoot)` export
alongside its existing `specsDir`/`configFile`/`guardrailScriptsDir`/
`knowledgeDbPath`, keeping it the single source of every path Newton
touches — even though `.gitignore` lives outside `.newton/`.

## Task Dependency Order

| Task | Slug        | Requires | Files touched                                                                                                                                                                                 |
| ---- | ----------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | init-script | —        | `plugins/newton/scripts/lib/paths.ts` (add `gitignoreFile`), `plugins/newton/scripts/init.ts` (new), `plugins/newton/tests/init.test.ts` (new), `plugins/newton/tests/paths.test.ts` (extend) |
| 2    | init-skill  | 1        | `plugins/newton/skills/init/SKILL.md` (new), `plugins/newton/.claude-plugin/plugin.json` (version `0.3.0` → `0.4.0`), `plugins/newton/.codex-plugin/plugin.json` (version `0.3.0` → `0.4.0`)  |
