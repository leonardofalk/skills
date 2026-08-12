---
name: intake
description: Use when Synapse needs to resolve a GitHub demand source (a single issue reference or a search query) into one or more DemandItems before seeding newton:brainstorm — gates on the branch-protection preflight first and refuses loudly if it is not configured, otherwise returns the resolved items as JSON.
model: sonnet
effort: medium
allowed-tools: Read, Bash
metadata:
  author: Leonardo <leonardo.falk@hotmail.com>
  created_at: 2026-08-09
  updated_at: 2026-08-09
---

# Synapse Intake

Resolve a demand source — a single GitHub issue reference or a search
query — into one or more `DemandItem`s. One deterministic script call;
no judgment calls about how to parse or route the input, that logic
lives entirely in `scripts/intake.ts`.

## Process

1. Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/intake.ts "<input>"`, where
   `<input>` is the issue reference or search query the caller
   supplied, quoted as a single argument.
2. Exit `0`: the script's stdout is `{ "items": [...] }` — parse it and
   confirm `items.length >= 1`. Zero items from a valid query is not a
   script error, but Synapse has nothing to seed `newton:brainstorm`
   with; stop and report that no matching issues were found rather
   than passing an empty seed downstream.
3. Exit nonzero: relay stderr verbatim and stop. This is Decision 14's
   branch-protection gate refusing, or a `gh` resolution failure —
   never work around either by retrying, resolving manually, or
   fabricating items.

## Hard Gates

- Never call `gh` yourself, and never parse issue references or search
  queries yourself — `scripts/intake.ts` is the only place that logic
  is allowed to live.
- Never proceed past a nonzero exit or an empty `items` array. Both
  mean Synapse has no seed for `newton:brainstorm`.
