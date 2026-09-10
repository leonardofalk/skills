---
name: scene
description: Capture compact read-only Blender scene metadata through a configured bridge.
model: sonnet
effort: medium
allowed-tools: Read, Bash
metadata:
  author: Leonardo <leonardo.falk@hotmail.com>
  created_at: 2026-09-09
  updated_at: 2026-09-09
---

# Blender scene inspection

This workflow is read-only for Blender. Require an explicit user-supplied
profile path and an explicit output directory. If either is absent, ask for it
and stop. If the user asks about a particular object without identifying it
unambiguously, ask them to identify the target and stop; never infer a target
from object names or geometry.

## Capture

First run exactly this doctor command, with the explicit user-supplied profile
path passed as the separate value after `--profile`:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.ts" --profile "<user-profile-path>"
```

Parse only its single `DoctorReportV1` stdout line. Continue only when that
sole report has the successful shape: schema version `1`, `status: "ok"`,
`code: "ok"`, server identity, and `sceneRead: true`. For a nonzero command,
malformed report, or any other report, stop with the stable command outcome
and do not relay child output.

Only then run exactly this snapshot command, with the explicit user-supplied
profile path and explicit output directory as separate values:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/snapshot.ts" --profile "<user-profile-path>" --output "<user-output-directory>"
```

On exit `0`, parse only the single `SnapshotCommandResultV1` stdout line. Read
its named artifact and validate it as `SceneSnapshotV1`. Use its supplied
`sourceFingerprint` exactly as provided to report captured facts and the
artifact path. Do not recompute, shorten, or invent the fingerprint.

For a malformed result, missing artifact, nonzero exit, or invalid artifact,
stop with the stable command outcome and no raw child output. Do not make any
connectivity, active-object, unit, mesh-count, bound, visibility, or hierarchy
claim until both the valid doctor report and valid snapshot artifact are
available.

The deterministic CLI may create only the requested snapshot output. Do not
save, render, navigate, edit, cut, export geometry, call the bridge directly,
run code in Blender, or give print, K2, FDM, connector, support, slicer, STL,
3MF, or G-code advice.
