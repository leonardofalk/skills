# Synapse

Synapse is an autonomous demand-to-PR orchestrator built on top of Newton. It takes a GitHub issue or an ad-hoc request through intake and brainstorming, delegates the build to `newton:work`, opens a non-draft GitHub pull request, and runs a bounded, non-interactive two-agent self-review loop on that PR.

## Usage

Invoke it with the `/synapse:run` slash command from a Claude Code or Codex session. When the self-review clears, Synapse hands the PR off for human merge. When it does not clear, Synapse loops back into `newton:work` (bounded) to address the finding, or escalates to a human when the finding means the wrong thing was built rather than the thing being built wrong. Merging is always a human action, backstopped by the branch-protection review requirements Synapse verifies are configured before it runs autonomously.
