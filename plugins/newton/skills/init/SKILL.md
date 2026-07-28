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
