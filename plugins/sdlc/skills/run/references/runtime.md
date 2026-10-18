# Deterministic runtime

Run Node >=24 from the project environment. Let `PLUGIN_ROOT` denote the installed
SDLC directory, resolved from the skill location, not another plugin's root.

```text
node <PLUGIN_ROOT>/scripts/sdlc.ts <command> <project-root> <request.json>
```

Write a real JSON request file with the host's file tool. Do not interpolate ticket
text into shell commands. Use temporary files outside the tracked tree, or ignored
`.sdlc/local/requests/` after setup. All output is JSON; exit 1 means the operation
did not finish. Report it and inspect state before retrying external mutations.

## Commands and inputs

| Command | Request fields | Result |
| --- | --- | --- |
| configure | `profile`, optional `expectedHash` | Validated shared profile; append local ignore rule |
| doctor | `{}` | GitHub verification, profile hash, named Jira tools; Jira still needs a host MCP read |
| start | `mode`, `owner`, `source` | New run plus writer `lease` |
| restart | `mode`, `owner`, `source`, previous `revision` | Archive completed activity and start a new one |
| status | `issue` | Read-only run, blockers, verification problems and configuration drift |
| claim | `issue`, `owner` | Existing run plus a new writer lease |
| release | `issue`, `lease` | Release this writer; no automatic expiration |
| event | writer envelope plus `event` | Validated state transition |
| observe | writer envelope plus `source` | Fresh Jira observation; context changes block advancement |
| branch | writer envelope | Prepare the scoped feature branch while in context or implementation |
| capture-head | writer envelope | Actual clean Git HEAD on the feature branch |
| checks | writer envelope plus `links` | Execute configured checks, save actual results at current HEAD |
| pr | writer envelope plus `title`, `bodyFile` | Observe/reuse/create draft PR and evaluate readiness |
| prepare-publication | writer envelope plus `id`, `kind`, `payload`, `sourceFingerprint` | Journal pending operation; publish/reconcile/skip |
| confirm-publication | writer envelope plus `id`, `reference` | Record verified external receipt |
| managed-body | `current`, `id`, `content`, optional `expectedHash` | Preserve human text around an owned Markdown block |

The writer envelope is `{ "issue": "TEAM-123", "revision": 4, "lease": "<returned-token>" }`.
Always use the latest returned revision. `owner` identifies the active host session.
The lease coordinates this checkout; it is not a service credential. Do not copy it
to Jira or committed documents. `restart` is allowed after completed refine/learn,
or from ready development into learn; it cannot interrupt an unfinished activity.

`source` is `{ "issue": "TEAM-123", "url": "https://jira.example.com/browse/TEAM-123",
"updatedAt": "2026-10-18T12:00:00Z", "content": { "summary": "...", "description": "...", "humanComments": [] } }`.
Use real values and the normalization in [integrations](integrations.md).

## Events

```json
{"type":"criteria","values":["AC-1","AC-2"]}
```

The brief defines each acceptance ID with observable behavior. IDs alone do not
establish correctness. Changing criteria during planning returns to refinement.

```json
{"type":"artifact","kind":"brief","path":".sdlc/work/TEAM-123/brief.md"}
{"type":"decision","decision":{"id":"D-1","question":"How long should access last?","critical":true}}
{"type":"decision","decision":{"id":"D-1","question":"How long should access last?","critical":true,"answer":"24 hours","actor":"Actual product owner","reference":"Jira comment URL or actual chat turn"}}
```

Artifact kinds: brief, plan, learning, release. The script reads and hashes the
actual file. Changing a recorded brief returns to refinement; changing a plan
returns to planning. Re-record changed artifacts before advancing. A critical answer must come from a human; technical assumptions use
`critical:false`, actor `agent`, and a justification reference. Do not invent actors.

```json
{"type":"evidence","evidence":{"id":"ready/acceptance-testable","kind":"gate","outcome":"passed","reference":".sdlc/work/TEAM-123/brief.md#acceptance","summary":"Each criterion identifies input and expected output","head":null,"criteria":[]}}
{"type":"evidence","evidence":{"id":"manual-ux","kind":"acceptance","outcome":"passed","reference":"Actual result artifact","summary":"Observed result and steps","head":"<captured-head>","criteria":["AC-2"]}}
{"type":"evidence","evidence":{"id":"self-review","kind":"review","outcome":"passed","reference":"Actual diff/review record","summary":"Agent self-review; human review pending","head":"<captured-head>","criteria":[]}}
```

Ready gates use `ready/<configured-name>` and null HEAD. Review gates use
`review/<configured-name>` and the captured HEAD. Outcomes are passed/failed/pending.
Check evidence cannot be supplied through `event`; `checks` executes the configured
commands. Its `links` map connects check IDs to acceptance IDs, e.g.
`{"unit":["AC-1"],"typecheck":[]}`. Review does not substitute for acceptance tests.

```json
{"type":"advance"}
{"type":"retry","failureId":"regression-ordering"}
{"type":"block","reason":"Required design decision pending"}
{"type":"unblock","reason":"Decision resolved at the referenced source"}
{"type":"reconcile","reason":"Human changed expiry; revalidate brief, plan, and evidence"}
```

Do not clear a blocker without evidence. Critical unanswered decisions and pending
source changes remain blockers independently of `unblock`. Two correction rounds
are allowed per failure, preserved through resumption/reconciliation.

## Storage and observations

- `.sdlc/config.json`: shared profile; fingerprint pins an activity's policy.
- `.sdlc/work/<ISSUE>/`: brief, technical plan and optional learning/release docs.
- `.sdlc/local/`: ignored run journals, leases, process locks, request files and logs.

Run updates use a process lock, a persistent writer lease and expected revision,
then atomically rename a new JSON file. Paths stay within the project and reject
symlink traversal. Do not edit state files by hand to bypass a gate.

Git checks require a clean tree. Write transient PR bodies, reports and requests
inside ignored storage. Commit technical documents before capturing HEAD. Record
verification only for the exact tested commit; logs/checkpoints themselves do not
change that commit. Profile changes deliberately block old activities; restore the
old profile to finish, or archive/restart through a reviewed completed boundary.

The journal's `completed` means the requested activity finished. Development ends
at `ready`, never at a production Done state. External read/write evidence comes
from the actual tool response and subsequent observation, not from a fabricated event.
