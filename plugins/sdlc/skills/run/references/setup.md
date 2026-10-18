# Configure the squad

Inspect the target repository and its delivery instructions before asking about
facts. Resolve its GitHub host, owner, repository, default branch, checks, and CI.
The user supplies business ownership and any team rules the repository cannot establish.

1. Discover Jira MCP capabilities from the host. Record actual tool names and
   inspect their input/output schemas. Required for reads: issue content, comments,
   links, status, and update timestamp. Automatic writes need update issue, comment
   search/read/create (edit if supported), available transitions, and transition.
   Never hardcode names from another installation or claim a capability was tested
   just because it is listed. Use a real issue read to prove connectivity.
2. Read `assets/profile.example.json`; replace example values with observed project
   facts. Assign product, design, engineering, and QA owners (one person may hold
   several roles). Map semantic ready/inProgress/inReview/done to existing Jira
   status IDs. Discover available transition IDs at execution time, not at setup.
3. Record the squad's Definition of Ready, review criteria, and Definition of Done
   as short, distinct gate names; the team context document explains their meaning.
   For example `acceptance-testable` means each acceptance criterion has observable
   expected behavior. Check commands are executable plus argument arrays, never
   shell strings. `ciChecks` lists the actual required CI check names (including
   matrix suffixes when present); discover them from the project's workflow/policy
   and observed GitHub checks. `requireCi` defaults to true; set false only when inspection and
   the squad's policy establish that local configured checks are sufficient, with
   an empty `ciChecks` list. A missing required check keeps the PR in draft.
   On Windows, a command such as `npm.cmd` needs a shell; instead configure the
   native Node executable with the installed `npm-cli.js` path and `test` as args.
   In WSL, use native WSL executables. Do not enable a shell fallback for ticket text.
4. Run `configure`, then `doctor` as described in [runtime](runtime.md). Doctor
   verifies GitHub authentication and repository identity; it deliberately reports
   Jira as unverified because only the host can perform the MCP read. Record that
   read's evidence separately in the setup summary.
5. Version `.sdlc/config.json` and relevant squad conventions; keep credentials in
   MCP/CLI authentication. Configure only appends `/.sdlc/local/` to `.gitignore`.
   Explain that configuration changes require a new activity or explicit review;
   existing runs are pinned to their original configuration fingerprint.

Before development, the configured checkout must be clean, with the shared profile
and ignore rule committed under the user's normal repository workflow. Do not
stage unrelated work to satisfy that requirement. A separate checkout is acceptable
when the user has active edits. No setup command commits or publishes automatically.

Missing write capabilities do not prevent local refinement. Report the missing
publication as pending; never mark it successful or silently switch Jira transports.
