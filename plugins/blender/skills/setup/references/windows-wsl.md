# Windows and WSL bridge context

The official Blender Lab add-on runs inside the Windows Blender session. Its
localhost socket is an internal TCP connection between that session and the
official bridge. This plugin does not connect to that socket directly. Doctor
starts the already configured official stdio bridge named by the explicit JSON
profile.

A listening port is not proof that the setup works. Only a doctor report with
`status: "ok"` and `sceneRead: true` proves that the complete path reached a
live `get_objects_summary` scene read.

`BridgeProfileV1` has these fields:

- `schemaVersion`: the number `1`.
- `command`: the already installed bridge executable name or location.
- `args`: an array of separate non-secret bridge arguments.
- `env`: a map of non-secret environment names and values.
- `cwd`: an optional non-secret working directory.
- `startupTimeoutMs`: startup wait time from 1,000 through 60,000 milliseconds.
- `toolTimeoutMs`: per-request wait time from 1,000 through 60,000 milliseconds.

The profile is a user-owned local JSON file. Do not place credentials or
secret-bearing environment names in it. Creating or editing a profile, or
changing Blender or Codex configuration, requires the user's explicit
authorization first. This reference explains the existing arrangement; it
does not change Blender or install a bridge.
