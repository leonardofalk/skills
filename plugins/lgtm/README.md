# LGTM

LGTM reviews GitHub pull requests with five parallel criterion agents and
deterministic script-owned scoring, localization, exact previews, and
idempotent publication.

## Usage

```text
/lgtm:review <PR> [--auto] [--locale=pt-BR|en-US|es-AR]
```

`<PR>` is a positive pull-request number. Flags may appear in either order and
at most once. Locale uses equals form only; unknown arguments, duplicate flags,
split-form locale, and unsupported locales fail before preflight or GitHub I/O.

Supported locales are:

- `pt-BR` (default)
- `en-US`
- `es-AR`

Locale controls agent messages, summaries, previews, safe errors, and final
reports. Criterion, severity, marker, and badge labels remain in English.

## Interactive mode

```text
/lgtm:review 1234
/lgtm:review 1234 --locale=en-US
```

Clarification questions remain available. After aggregation, LGTM renders the
exact summary and every planned mutation, including comments, destinations,
anchors, criteria, severities, and thread resolutions. No GitHub mutation occurs
until the reviewer explicitly confirms that preview. The future file-summary
URL appears as `{{MAIN_SUMMARY_URL}}`; no other preview value is symbolic.

## Automated mode

```text
/lgtm:review 1234 --auto
/lgtm:review 1234 --locale=es-AR --auto
```

`--auto` is fully non-interactive: it asks no clarification question and no
publication-confirmation question. Unanswered agent questions count as
`unverified`, prevent `APPROVE`, and still allow the resulting `COMMENT` review
to publish. A localized report is followed by one deterministic JSON line; that
JSON is the final nonempty output line.

## Publication behavior

All surviving `critical`, `high`, `medium`, and `low` findings are selected with
no cap. Every commentable finding is inline. LGTM never moves an unanchorable
finding to a nearby line; its full rendered comment and safe reason remain in the
concise main summary while other findings continue inline.

Inline comments start with an English criterion/severity Shields badge using
`critical/red`, `high/orange`, `medium/yellow`, or `low/blue`. The preferred main
summary is a file-level comment and the atomic review body links to it. If that
comment cannot be created, the full summary safely falls back to the review body.
Marker reconciliation resumes missing operations without duplicating successful
writes. Review events are only `COMMENT` or `APPROVE`, never `REQUEST_CHANGES`.

## Validation

```bash
npm run validate
npm test
```

`npm run validate` validates marketplace and plugin manifests only. `npm test`
runs the test and coverage suite separately.
