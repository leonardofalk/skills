# LGTM

LGTM reviews GitHub pull requests by fanning out five parallel scoring agents — spec, security, quality, patterns, and performance — then combining their scores into one deterministic confidence score.

## Usage

Invoke it with the `/lgtm:review` slash command from a Claude Code or Codex session while a PR is open. LGTM submits a single atomic review carrying line-anchored inline comments and an approval verdict, rather than piecemeal comments.
