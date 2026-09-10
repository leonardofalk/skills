---
name: setup
description: Diagnose an already configured Blender MCP bridge through its explicit profile path.
model: sonnet
effort: medium
allowed-tools: Read, Bash
metadata:
  author: Leonardo <leonardo.falk@hotmail.com>
  created_at: 2026-09-09
  updated_at: 2026-09-09
---

# Blender setup

Use this skill only to diagnose an already configured bridge. Accept a
diagnosis only when the user provides an explicit user-supplied profile path.
If it is absent, ask for that path and stop.

Use `references/windows-wsl.md` only when the user needs Windows or WSL
configuration context.

## Diagnose

Run exactly this command, with the explicit user-supplied profile path passed
as the separate value after `--profile`:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.ts" --profile "<user-profile-path>"
```

Parse exactly one `DoctorReportV1` from stdout. Base every connection claim on
that report alone. If the command exits nonzero or stdout is malformed, stop.
Do not retry, probe a port, use another MCP client, or relay stderr, raw
profiles, exception text, file locations, or credentials.

When `status` is `ok`, report the validated server name, its version when the
report provides one, and that a live scene summary was proven. For an error
report, give concise guidance for its stable `code`:

- `profile_invalid`: ask the user to review the user-owned profile locally.
- `bridge_start_failed`: ask the user to confirm the existing bridge setup.
- `initialize_failed`: ask the user to review the bridge compatibility.
- `required_tool_missing`: explain that the configured bridge lacks a required
  read capability.
- `scene_read_failed`: explain that the bridge could not complete its live
  scene read.
- `timeout`: ask the user to review the configured timeout and bridge state.

Never declare the bridge functional after an error, malformed report, or
nonzero result.

## Configuration requests

If the user asks to configure the bridge, first ask for explicit authorization
before creating a profile or changing any configuration. Until that
authorization is supplied, explain fields from the reference if useful, but do
not write a file or change Blender, Codex, or the bridge. This skill provides
no installer, profile writer, or automatic configuration path, and it must not
create a profile merely because one is missing. Never embed code for Blender.
