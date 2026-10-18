# Jira MCP and GitHub CLI

## Jira source contract

Discover the configured tool names and schemas in the active host. Normalize a
real read into `{issue, url, updatedAt, content}`. `content` is a JSON object with
business inputs: summary, description, acceptance fields, dependencies and human
comments relevant to this demand. Exclude agent-owned publication comments and
workflow status from this business fingerprint, so the skill's own progress
updates do not look like changed requirements. Preserve human edits to managed
content: an edit is new business input and must not be filtered out. Keep the
normalization consistent on every read; retain source URLs in the brief.

The timestamp detects freshness; the canonical content hash detects semantic
context changes. The host must supply observations, not guessed values. The CLI
cannot call or independently authenticate the host's MCP tools.

## Publication protocol

1. Read the current remote issue/comments/status immediately before writing; run
   `observe`. Reconcile meaningful business changes first. Preserve human text and
   rich formatting. For Jira ADF, use the actual tool's supported representation;
   never replace an ADF document with a Markdown string blindly.
2. Prefer one clearly identified SDLC summary comment when the tool can edit it;
   otherwise append a phase-specific comment with a unique operation marker.
   Update the issue description only when the tool supports preserving its other
   content and this activity authorizes that improvement. Unresolved questions
   remain visible as questions, never as accepted requirements.
3. Run `prepare-publication` with a stable id, kind, exact payload, and current
   source fingerprint. The returned marker must be included in the comment or
   managed content. `publish` permits the planned write; `skip` means already
   confirmed; `reconcile` means a previous result is uncertain and must be read.
   A new business-context fingerprint needs a new operation id; an old receipt
   cannot confirm a publication against changed requirements.
4. Execute the named MCP tool, then re-read the target to verify the actual result.
   Run `confirm-publication` only with an observed remote receipt (URL/comment ID
   or issue+status+timestamp). A successful request alone is not proof of a result.
5. If an operation timed out, search for its marker or intended transition. If
   present, confirm; if absence can be established, use a new explicitly recorded
   retry id. Preserve the original pending record and explain that reconciliation.
   If the result cannot be established, leave it pending and stop that publication.

Transition payloads use a semantic `target`: ready, inProgress, or inReview. Resolve
that target through the profile's status ID and the issue's currently available
transitions. Never assume status ID equals transition ID, invent a workflow, or
move backward to a prior stage on resume. If already at the intended or a later
state, record what was observed and avoid a redundant transition. No automatic Done.

For Markdown bodies, `managed-body` replaces only its marked block and rejects
human modifications within that block unless reconciled. Preserve all surrounding
text. These tools provide optimistic checks, not remote compare-and-swap: avoid
simultaneous writers and reread immediately before mutation.

## GitHub

Use the installed `gh`, never a GitHub MCP fallback. Doctor checks authentication,
repository identity and origin. Commands take argument arrays; multiline bodies
use files. Credentials remain in `gh` authentication. GitHub Enterprise uses the
profile's hostname. PR creation is reconciled by repository+branch+base, including
closed PRs; a closed or merged match is a decision to surface, not permission to
create a duplicate. A ready PR is still waiting for a human's review and merge.
