# Blender plugin

This plugin provides inspection skills and deterministic Creality K2 FDM contract primitives for an existing official Blender
MCP bridge.

- `blender:setup` diagnoses a configured bridge with one live scene read.
- `blender:scene` captures a compact, read-only scene metadata artifact.

The bridge profile is a user-owned local JSON file. Doctor uses this fixed form
with a placeholder profile path:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.ts" --profile "<user-profile-path>"
```

A successful doctor report has `status: "ok"` and `sceneRead: true`; that is
evidence that the configured bridge completed a live scene summary read.

After doctor succeeds, scene capture uses this fixed form with placeholder
paths:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/snapshot.ts" --profile "<user-profile-path>" --output "<user-output-directory>"
```

The command writes `<user-output-directory>/scene-snapshot.v1.json` and
returns its full SHA-256 source fingerprint. For Windows and WSL context, see
[the setup reference](skills/setup/references/windows-wsl.md).

This version neither installs nor configures Blender, changes a scene, exports
geometry, nor performs FDM preparation. Profile creation or configuration
requires explicit user authorization.
