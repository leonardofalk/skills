# ai-marketplace

Leonardo's personal Claude Code plugin marketplace: a local-only git
repository conforming to Claude Code's native
`.claude-plugin/marketplace.json` schema.

## One-time setup

```bash
make install-hooks
```

This points `core.hooksPath` at `scripts/hooks` so every commit runs
`make validate` (manifest validation) via the pre-commit hook. It is not
run automatically by a bare `make` — a bare `make` must never mutate git
config as a side effect.

## Adding this marketplace to Claude Code

```bash
claude plugin marketplace add /home/leonardo/projects/ai-marketplace
```

## Installing Newton

```bash
claude plugin install newton
```

Newton is currently a minimal stub: one placeholder skill
(`planning-stub`) that proves the install and skill-invocation path
works end-to-end. Its real skill set is designed in a separate,
follow-up plan ("Newton Improvement Plan").

## Adding a future plugin

1. Create a new `plugins/<name>/` directory with its own
   `.claude-plugin/plugin.json`.
2. Add a new entry for it in the root `.claude-plugin/marketplace.json`.
3. Run `make validate` to confirm both manifests are valid.

## Validation

```bash
make validate
```

Runs `claude plugin validate --strict` against the marketplace root and
every plugin directory. Fails loudly and immediately on the first bad
manifest — `set -euo pipefail` means the real `claude` exit code and
error message reach the terminal unmodified.
