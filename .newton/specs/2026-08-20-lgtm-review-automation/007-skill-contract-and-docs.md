---
task: 7
slug: skill-contract-and-docs
requires: [1, 2, 3, 4, 5, 6]
status: pending
model: opus
effort: high
files:
  - plugins/lgtm/skills/review/SKILL.md
  - plugins/lgtm/README.md
  - plugins/lgtm/.claude-plugin/plugin.json
  - plugins/lgtm/.codex-plugin/plugin.json
  - plugins/lgtm/plugin.yaml
  - .claude-plugin/marketplace.json
  - .agents/plugins/marketplace.json
---

# Task Seven — Skill Contract and Documentation

Read `000-overview.md` first.

## Goal

Expose the approved interactive and fully automated review contract through the
LGTM skill, English documentation, and incrementally updated plugin manifests
without adding a runtime entry point or moving deterministic decisions into the
skill.

## Interfaces

Consume only these runtime contracts completed by Tasks 001–006 (plus the
existing `FetchPrResult` and `AgentResult` contracts). Task 004 state
reconciliation and Task 005 thread resolution are intentionally not called by
the skill because Task 006 already composes both inside `publishPlan`.

```ts
// scripts/lib/invocation.ts
export type Locale = "pt-BR" | "en-US" | "es-AR";
export interface InvocationOptions {
  readonly pr: number;
  readonly auto: boolean;
  readonly locale: Locale;
}
export function parseInvocation(argv: readonly string[]): Readonly<InvocationOptions>;

// scripts/aggregate.ts
export interface AggregateInput {
  results: AgentResult[];
  existingComments: string[];
  unverifiedCount: number;
  locale: Locale;
}
export function buildAggregate(input: AggregateInput): AggregateOutput;

// scripts/lib/validate-findings.ts
export function parseAgentResult(raw: unknown): AgentResult;

// scripts/lib/locales.ts and scripts/lib/publication-plan.ts
export function getLocale(locale: Locale): LocaleText;
export function createPublicationPlan(
  options: InvocationOptions,
  aggregate: AggregateOutput,
  files: readonly FileDiff[],
  unanswered: readonly UnansweredQuestion[],
): PublicationPlan;
export function renderPreview(plan: PublicationPlan): string;

// scripts/submit-review.ts
export interface PublicationResult {
  readonly status: "completed" | "partial" | "failed";
  readonly locale: Locale;
  readonly score: number;
  readonly verdict: "APPROVE" | "COMMENT";
  readonly runFingerprint: string;
  readonly summaryUrl: string | null;
  readonly reviewUrl: string | null;
  readonly inline: number;
  readonly unanchored: number;
  readonly unverified: number;
  readonly severity: Readonly<Record<Severity, number>>;
  readonly resolvedThreads: number;
  readonly unansweredQuestions: number;
  readonly commentsNotPublished: number;
  readonly errors: readonly PublishedSafeError[];
}
export function publishPlan(
  plan: PublicationPlan,
  headSha: string,
  runner?: PublicationRunner,
): Promise<PublicationResult>;
```

The task produces no new TypeScript export. Its public interface is:

```text
/lgtm:review <PR> [--auto] [--locale=pt-BR|en-US|es-AR]
```

The only result serialization added here is local orchestration code over the
real `PublicationResult`; it is not a new exported renderer or executable skill
entry point.

## Steps

- [ ] **Step 1: Run a closed RED contract check before editing.**

  Run from the repository root. The check validates all seven target files,
  rejects missing or duplicate `lgtm` marketplace entries, and pins the
  non-LGTM marketplace content by hash so the implementation cannot replace a
  marketplace with an LGTM-only document.

  ```bash
  node --input-type=module <<'NODE'
  import assert from "node:assert/strict";
  import { createHash } from "node:crypto";
  import { readFileSync } from "node:fs";
  import { parse } from "yaml";

  const DESCRIPTION = "Review GitHub PRs with localized feedback, exact previews, fully non-interactive automation, and idempotent inline publication.";
  const read = (path) => readFileSync(path, "utf8");
  const json = (path) => JSON.parse(read(path));
  const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const one = (plugins, name, label) => {
    const matches = plugins.filter((plugin) => plugin.name === name);
    assert.equal(matches.length, 1, `${label} must contain exactly one ${name} entry`);
    return matches[0];
  };
  const withoutPlugins = (marketplace) => Object.fromEntries(Object.entries(marketplace).filter(([key]) => key !== "plugins"));

  const skill = read("plugins/lgtm/skills/review/SKILL.md");
  const readme = read("plugins/lgtm/README.md");
  for (const value of ["parseInvocation", "parseAgentResult", "buildAggregate", "getLocale", "createPublicationPlan", "renderPreview", "publishPlan", "JSON.stringify", "node --input-type=module", "LGTM_HARNESS_START"]) {
    assert.ok(skill.includes(value), `skill missing real contract ${value}`);
  }
  for (const value of ["buildPublicationPlan", "renderInteractivePreview", "renderLocalizedReport", "renderAutomationJson", "submitReview", "resolveThreads"]) {
    assert.ok(!skill.includes(value), `skill contains unavailable contract ${value}`);
  }
  assert.ok(skill.includes("/lgtm:review <PR> [--auto] [--locale=pt-BR|en-US|es-AR]"));
  assert.match(skill, /--auto[^\n]*fully non-interactive|fully non-interactive[^\n]*--auto/);
  assert.ok(readme.includes("## Automated mode") && readme.includes("`pt-BR` (default)"));

  const claude = json("plugins/lgtm/.claude-plugin/plugin.json");
  const codex = json("plugins/lgtm/.codex-plugin/plugin.json");
  const hermes = parse(read("plugins/lgtm/plugin.yaml"));
  for (const manifest of [claude, codex, hermes]) {
    assert.equal(manifest.name, "lgtm");
    assert.equal(manifest.version, "0.2.0");
    assert.equal(manifest.description, DESCRIPTION);
  }
  assert.deepEqual(claude.author, { name: "Leonardo", email: "leonardo.falk@hotmail.com" });
  assert.equal(claude.license, "UNLICENSED");
  assert.deepEqual(codex.author, claude.author);
  assert.equal(codex.license, "UNLICENSED");
  assert.equal(codex.skills, "./skills/");
  assert.equal(hermes.manifest_version, 1);
  assert.equal(hermes.kind, "standalone");
  assert.deepEqual(hermes.skills, ["./skills/review"]);

  const claudeMarket = json(".claude-plugin/marketplace.json");
  assert.equal(new Set(claudeMarket.plugins.map(({ name }) => name)).size, claudeMarket.plugins.length, "Claude marketplace contains duplicate names");
  assert.equal(hash(withoutPlugins(claudeMarket)), "dce52c7ff01ab8b29dafbda4f22eafe4160d342f18520bded8311425b1cc5ac9");
  assert.equal(hash(one(claudeMarket.plugins, "newton", "Claude marketplace")), "28ae7fac3facaa94ac66d4a44ad03acebc1d6209d6e9bdad33e5ea9f458027d4");
  assert.equal(hash(one(claudeMarket.plugins, "synapse", "Claude marketplace")), "7e4acec31320188f3ecc66e7de5b744d8bef0a2aac15f21855c1a993f8d03c0c");
  assert.deepEqual(one(claudeMarket.plugins, "lgtm", "Claude marketplace"), {
    name: "lgtm", version: "0.2.0", description: DESCRIPTION,
    author: { name: "Leonardo", email: "leonardo.falk@hotmail.com" },
    category: "productivity", source: "./plugins/lgtm",
  });

  const agentsMarket = json(".agents/plugins/marketplace.json");
  assert.equal(new Set(agentsMarket.plugins.map(({ name }) => name)).size, agentsMarket.plugins.length, "Codex marketplace contains duplicate names");
  assert.equal(hash(withoutPlugins(agentsMarket)), "4ad31fd94ab2e9259d36856eeceec1ea5b69c3d7ef9d29800cbd798ea5552c3f");
  assert.equal(hash(one(agentsMarket.plugins, "newton", "Codex marketplace")), "920bf103095e37e37f59d79e330220f463c4d227db145aa485a67a30b2830d43");
  assert.equal(hash(one(agentsMarket.plugins, "synapse", "Codex marketplace")), "e3a6797d663a512d4ac65a12888bc56f7128b754564fc6288cefff82b1220698");
  assert.deepEqual(one(agentsMarket.plugins, "lgtm", "Codex marketplace"), {
    name: "lgtm", version: "0.2.0", description: DESCRIPTION,
    source: { source: "local", path: "./plugins/lgtm" },
    policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
    category: "Productivity",
  });
  console.log("LGTM skill, documentation, and manifests are synchronized");
  NODE
  ```

  Expect exit `1` with an `AssertionError` naming the first missing skill
  contract or the old `0.1.0` manifest version. A passing result is an invalid
  RED phase.

- [ ] **Step 2: Replace `plugins/lgtm/skills/review/SKILL.md` with the complete English skill.**

  ````markdown
  ---
  name: review
  description: Use when the user asks to review, score, or check a GitHub pull request, or invokes /lgtm:review, in an interactive or fully automated localized workflow.
  argument-hint: "<PR> [--auto] [--locale=pt-BR|en-US|es-AR]"
  model: opus
  effort: high
  allowed-tools: Read, Bash, Agent, AskUserQuestion
  metadata:
    author: Leonardo <leonardo.falk@hotmail.com>
    created_at: 2026-08-01
    updated_at: 2026-08-21
  ---

  # LGTM Review

  Review one GitHub pull request. Deterministic scripts validate, aggregate,
  render, reconcile, and publish; five agents judge only their criterion. Never
  calculate a score or verdict in the skill.

  ```text
  /lgtm:review <PR> [--auto] [--locale=pt-BR|en-US|es-AR]
  ```

  ## Entry gate

  Bind the already-tokenized values after `/lgtm:review` to the Bash array
  `INVOCATION_TOKENS`; never use `eval`, split a string, or concatenate a command.
  Run this gate with each token as a separate argument before preflight, GitHub,
  agents, or temporary-file creation:

  ```bash
  node --input-type=module - "${INVOCATION_TOKENS[@]}" <<'NODE'
  /* LGTM_ENTRY_START */
  import { pathToFileURL } from "node:url";
  import { resolve } from "node:path";
  try {
    const root = process.env.CLAUDE_PLUGIN_ROOT;
    if (typeof root !== "string" || root.length === 0) throw new Error("missing root");
    const { parseInvocation } = await import(pathToFileURL(resolve(root, "scripts/lib/invocation.ts")).href);
    process.stdout.write(`${JSON.stringify(parseInvocation(process.argv.slice(2)))}\n`);
  } catch {
    process.stderr.write("lgtm: invocation_failed\n");
    process.exitCode = 2;
  }
  /* LGTM_ENTRY_END */
  NODE
  ```

  Stop if it fails. The parser accepts one positive PR followed by optional,
  non-duplicate `--auto` and equals-form locale flags in either order; defaults
  are `auto: false` and `locale: "pt-BR"`. Do not reinterpret invalid tokens.
  Then run preflight without exposing its raw stderr:

  ```bash
  node "${CLAUDE_PLUGIN_ROOT}/scripts/preflight.ts" >/dev/null 2>/dev/null
  ```

  Stop with safe code `preflight_failed` on failure. Only now create a private
  directory (`umask 077; STATE_DIR="$(mktemp -d)"`) and fetch with a separate PR
  argument:

  ```bash
  node "${CLAUDE_PLUGIN_ROOT}/scripts/fetch-pr.ts" "${INVOCATION_TOKENS[0]}" >"${STATE_DIR}/fetch.json" 2>"${STATE_DIR}/fetch.stderr"
  ```

  On any failure, remove only the resolved `STATE_DIR`, emit a stable stage/code,
  and stop. Never expose raw stderr, exception details, stacks, credentials,
  tokens, or unvalidated PR/agent content.

  ## Review pipeline

  1. Preserve `FetchPrResult`. Report excluded/truncated paths safely and run
     `resolve-spec.ts`; use only its human-authored sections and provenance.
  2. Dispatch exactly `spec`, `security`, `quality`, `patterns`, and `performance`
     in one parallel batch. Give each only its charter, locale, PR metadata,
     resolved spec, files, and diff. Each agent writes only JSON to its fixed
     `${STATE_DIR}/agent-<criterion>.json` path with mode `0600`; never interpolate
     an agent response into shell. Finding text uses the selected locale; enums
     stay English.
  3. Interactive mode batches questions once and redispatches only agents whose
     questions were answered; final agent JSON retains unanswered questions.
     `--auto` asks nothing, redispatches nothing, and retains every question.
  4. Materialize this temporary harness after the five final JSON files exist.
     It imports only real `.ts` exports, bounds every file before `JSON.parse`,
     validates all five `AgentResult` values, creates the plan without GitHub
     mutation, persists it once, and revalidates that exact persisted plan before
     publication.

  ```bash
  HARNESS="${STATE_DIR}/harness.mjs"
  umask 077
  cat >"${HARNESS}" <<'LGTM_HARNESS'
  /* LGTM_HARNESS_START */
  import assert from "node:assert/strict";
  import { constants } from "node:fs";
  import { open, realpath, rm, writeFile } from "node:fs/promises";
  import { isAbsolute, relative, resolve } from "node:path";
  import { pathToFileURL } from "node:url";

  const CRITERIA = Object.freeze(["spec", "security", "quality", "patterns", "performance"]);
  const CAPS = Object.freeze({ fetch: 8 * 1024 * 1024, agent: 1024 * 1024, plan: 8 * 1024 * 1024 });
  const [mode, rawStateDir, ...invocationTokens] = process.argv.slice(2);
  let stateRoot;
  let options;

  function fixedPath(root, name) {
    const target = resolve(root, name);
    const rel = relative(root, target);
    if (rel === ".." || rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || isAbsolute(rel)) {
      throw new Error("invalid state path");
    }
    return target;
  }

  async function readJson(root, name, cap) {
    const handle = await open(fixedPath(root, name), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size < 1 || stat.size > cap) throw new Error("invalid JSON artifact");
      const bytes = await handle.readFile();
      if (bytes.byteLength > cap) throw new Error("oversized JSON artifact");
      return JSON.parse(bytes.toString("utf8"));
    } finally {
      await handle.close();
    }
  }

  function validateFetch(value, expectedPr) {
    assert.ok(value && typeof value === "object" && !Array.isArray(value));
    assert.deepStrictEqual(Object.keys(value).sort(), ["diffText", "excluded", "existingComments", "files", "pr", "truncated"]);
    assert.ok(value.pr && typeof value.pr === "object" && !Array.isArray(value.pr));
    assert.equal(value.pr.number, expectedPr);
    assert.match(value.pr.headRefOid, /^[0-9a-f]{40}$/);
    assert.ok(Array.isArray(value.files) && Array.isArray(value.existingComments) && Array.isArray(value.truncated));
    assert.ok(value.existingComments.every((item) => typeof item === "string"));
    assert.ok(value.truncated.every((item) => typeof item === "string"));
    return value;
  }

  function serializePublicationResult(result, auto, getLocale) {
    const text = getLocale(result.locale);
    const report = [
      `${text.verdict}: ${result.verdict}`,
      `${text.score}: ${result.score}/100`,
      `${text.severities}: critical=${result.severity.critical}, high=${result.severity.high}, medium=${result.severity.medium}, low=${result.severity.low}`,
      `${text.destination}/${text.inline}: ${result.inline}`,
      `${text.unanchored}: ${result.unanchored}`,
      `${text.unverified}: ${result.unverified}`,
      `${text.threadResolutions}: ${result.resolvedThreads}`,
      `${text.unansweredQuestions}: ${result.unansweredQuestions}`,
      ...result.errors.map(({ message }) => `- ${message}`),
    ].join("\n");
    if (!auto) return Object.freeze([report]);
    return Object.freeze([report, JSON.stringify({
      status: result.status,
      locale: result.locale,
      score: result.score,
      verdict: result.verdict,
      runFingerprint: result.runFingerprint,
      summaryUrl: result.summaryUrl,
      reviewUrl: result.reviewUrl,
      inline: result.inline,
      unanchored: result.unanchored,
      unverified: result.unverified,
      severity: { critical: result.severity.critical, high: result.severity.high, medium: result.severity.medium, low: result.severity.low },
      resolvedThreads: result.resolvedThreads,
      unansweredQuestions: result.unansweredQuestions,
      commentsNotPublished: result.commentsNotPublished,
      errors: result.errors.map(({ stage, code, message }) => ({ stage, code, message })),
    })]);
  }

  async function loadContracts() {
    const configuredRoot = process.env.CLAUDE_PLUGIN_ROOT;
    if (typeof configuredRoot !== "string" || configuredRoot.length === 0) throw new Error("missing plugin root");
    const root = await realpath(configuredRoot);
    const moduleUrl = (name) => {
      const target = resolve(root, name);
      const rel = relative(root, target);
      if (rel === ".." || rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || isAbsolute(rel)) throw new Error("invalid module path");
      return pathToFileURL(target).href;
    };
    const [invocation, findings, aggregate, locales, planning, publisher] = await Promise.all([
      import(moduleUrl("scripts/lib/invocation.ts")),
      import(moduleUrl("scripts/lib/validate-findings.ts")),
      import(moduleUrl("scripts/aggregate.ts")),
      import(moduleUrl("scripts/lib/locales.ts")),
      import(moduleUrl("scripts/lib/publication-plan.ts")),
      import(moduleUrl("scripts/submit-review.ts")),
    ]);
    return Object.freeze({
      parseInvocation: invocation.parseInvocation,
      parseAgentResult: findings.parseAgentResult,
      buildAggregate: aggregate.buildAggregate,
      getLocale: locales.getLocale,
      createPublicationPlan: planning.createPublicationPlan,
      renderPreview: planning.renderPreview,
      publishPlan: publisher.publishPlan,
    });
  }

  async function buildPlan(contracts) {
    const fetchResult = validateFetch(await readJson(stateRoot, "fetch.json", CAPS.fetch), options.pr);
    const results = [];
    for (const criterion of CRITERIA) {
      const result = contracts.parseAgentResult(await readJson(stateRoot, `agent-${criterion}.json`, CAPS.agent));
      assert.equal(result.criterion, criterion);
      results.push(result);
    }
    assert.deepStrictEqual([...results.map(({ criterion }) => criterion)].sort(), [...CRITERIA].sort());
    const unanswered = results.flatMap(({ criterion, questions }) => questions.map(({ id, text, blocks }) => ({ criterion, id, text, blocks: [...blocks] })));
    const aggregateOutput = contracts.buildAggregate({
      results,
      existingComments: [...fetchResult.existingComments],
      unverifiedCount: unanswered.length + fetchResult.truncated.length,
      locale: options.locale,
    });
    assert.ok(!(aggregateOutput.verdict === "APPROVE" && aggregateOutput.unverified > 0));
    const plan = contracts.createPublicationPlan(options, aggregateOutput, fetchResult.files, unanswered);
    return Object.freeze({ fetchResult, plan });
  }

  async function cleanup() {
    await rm(stateRoot, { recursive: true, force: true });
  }

  try {
    if (mode !== "plan" && mode !== "publish") throw new Error("invalid mode");
    if (typeof rawStateDir !== "string" || rawStateDir.length === 0) throw new Error("missing state");
    stateRoot = await realpath(resolve(rawStateDir));
    const contracts = await loadContracts();
    options = contracts.parseInvocation(invocationTokens);
    const built = await buildPlan(contracts);
    if (mode === "plan") {
      const preview = contracts.renderPreview(built.plan);
      const encoded = `${JSON.stringify(built.plan)}\n`;
      if (Buffer.byteLength(encoded) > CAPS.plan) throw new Error("oversized plan");
      await writeFile(fixedPath(stateRoot, "plan.json"), encoded, { encoding: "utf8", flag: "wx", mode: 0o600 });
      if (!options.auto) process.stdout.write(`${preview}\n`);
    } else {
      const persistedPlan = await readJson(stateRoot, "plan.json", CAPS.plan);
      assert.deepStrictEqual(persistedPlan, built.plan);
      const result = await contracts.publishPlan(persistedPlan, built.fetchResult.pr.headRefOid);
      const output = serializePublicationResult(result, options.auto, contracts.getLocale);
      await cleanup();
      stateRoot = undefined;
      for (const line of output) process.stdout.write(`${line}\n`);
    }
  } catch {
    let code = "orchestration_failed";
    if (stateRoot !== undefined) {
      try { await cleanup(); stateRoot = undefined; } catch { code = "cleanup_failed"; }
    }
    if (options?.auto === true || invocationTokens.includes("--auto")) {
      process.stdout.write(`${JSON.stringify({ status: "failed", code })}\n`);
    } else {
      process.stderr.write(`lgtm: ${code}\n`);
    }
    process.exitCode = 1;
  }
  /* LGTM_HARNESS_END */
  LGTM_HARNESS
  chmod 600 "${HARNESS}"
  ```

  5. Run the non-mutating phase with raw tokens still separated:

     ```bash
     node --input-type=module - plan "${STATE_DIR}" "${INVOCATION_TOKENS[@]}" <"${HARNESS}"
     ```

     It calls `buildAggregate`, `createPublicationPlan`, and `renderPreview` and
     persists `${STATE_DIR}/plan.json` with exclusive creation. Interactive mode
     displays the exact preview without rewriting or truncating it; its only
     placeholder is `{{MAIN_SUMMARY_URL}}`. Ask once for explicit confirmation in
     the same turn. On decline or missing confirmation, resolve and remove only
     `STATE_DIR`, then stop without GitHub mutation.
  6. `--auto` is fully non-interactive: after a successful plan phase, immediately
     run publish. Interactive mode runs the same command only after confirmation:

     ```bash
     node --input-type=module - publish "${STATE_DIR}" "${INVOCATION_TOKENS[@]}" <"${HARNESS}"
     ```

     Publish rereads bounded JSON, revalidates every agent, recreates the expected
     plan, deep-compares it with the persisted `PublicationPlan`, and passes that
     exact persisted object to `publishPlan(plan, headRefOid)` exactly once. Do not
     call publication-state/thread functions or retry mutations. `publishPlan`
     owns reconciliation, fallback, atomic inline review, thread safety, and resume.
     It permits only `COMMENT`/`APPROVE`, never `REQUEST_CHANGES`.
  7. The harness serializes the real `PublicationResult` in fixed field order,
     successfully removes all temporary artifacts before printing any result, and
     prints returned strings in order. With `--auto`, the deterministic JSON is
     the final nonempty line; no agent, cleanup, debug, or tool output may follow.

  Every surviving `critical`, `high`, `medium`, and `low` finding is uncapped.
  Anchored findings are inline; unanchorable findings are never relocated and
  remain complete in the concise main summary with a safe reason. English badge
  labels use `critical/red`, `high/orange`, `medium/yellow`, and `low/blue`.
  The harness is temporary orchestration, not a plugin export or persistent entry
  point.
  ````

- [ ] **Step 3: Replace `plugins/lgtm/README.md` with the complete English documentation.**

  ````markdown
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
  ````

- [ ] **Step 4: Apply only targeted manifest metadata patches.**

  Apply this exact patch. It changes LGTM version/descriptions and necessary
  Codex interface descriptions while retaining author, license,
  `manifest_version`, kind, skills, marketplace owners/policies/interfaces, and
  the complete `newton` and `synapse` entries.

  ```diff
  *** Begin Patch
  *** Update File: plugins/lgtm/.claude-plugin/plugin.json
  @@
  -  "description": "Review GitHub PRs using five parallel agents scoring against spec, security, quality, patterns, performance — computes deterministic confidence score and submits atomic review.",
  -  "version": "0.1.0",
  +  "description": "Review GitHub PRs with localized feedback, exact previews, fully non-interactive automation, and idempotent inline publication.",
  +  "version": "0.2.0",
  *** Update File: plugins/lgtm/.codex-plugin/plugin.json
  @@
  -  "description": "Review GitHub PRs using five parallel agents scoring against spec, security, quality, patterns, performance — computes deterministic confidence score and submits atomic review.",
  -  "version": "0.1.0",
  +  "description": "Review GitHub PRs with localized feedback, exact previews, fully non-interactive automation, and idempotent inline publication.",
  +  "version": "0.2.0",
  @@
  -    "shortDescription": "Deterministic GitHub PR review using parallel agents.",
  -    "longDescription": "Scores PRs against spec, security, quality, patterns, and performance using five parallel criterion agents. Submits atomic review carrying line-anchored inline comments and approval verdict based on score and critical/high findings.",
  +    "shortDescription": "Localized, idempotent GitHub PR reviews.",
  +    "longDescription": "Reviews pull requests with five parallel criterion agents, deterministic scoring, strict locales, exact interactive previews, fully non-interactive automation, and idempotent inline publication.",
  *** Update File: plugins/lgtm/plugin.yaml
  @@
  -version: 0.1.0
  -description: "Review GitHub PRs using five parallel agents scoring against spec, security, quality, patterns, performance — computes deterministic confidence score and submits atomic review."
  +version: 0.2.0
  +description: "Review GitHub PRs with localized feedback, exact previews, fully non-interactive automation, and idempotent inline publication."
  *** Update File: .claude-plugin/marketplace.json
  @@
       {
         "name": "lgtm",
  -      "description": "Review GitHub PRs using five parallel agents scoring against spec, security, quality, patterns, performance — computes deterministic confidence score and submits atomic review.",
  +      "version": "0.2.0",
  +      "description": "Review GitHub PRs with localized feedback, exact previews, fully non-interactive automation, and idempotent inline publication.",
  *** Update File: .agents/plugins/marketplace.json
  @@
       {
         "name": "lgtm",
  +      "version": "0.2.0",
  +      "description": "Review GitHub PRs with localized feedback, exact previews, fully non-interactive automation, and idempotent inline publication.",
         "source": {
  *** End Patch
  ```

- [ ] **Step 5: Run the complete closed contract check GREEN.**

  Rerun the exact Step 1 command without changing any assertion.

  Expect exit `0` and stdout exactly:

  ```text
  LGTM skill, documentation, and manifests are synchronized
  ```

- [ ] **Step 6: Validate manifests, tests, diffs, and contract grounding separately.**

  ```bash
  npm run validate
  npm test
  CHECK_DIR="$(mktemp -d)"
  sed -n '/^\/\* LGTM_ENTRY_START \*\//,/^\/\* LGTM_ENTRY_END \*\//p' plugins/lgtm/skills/review/SKILL.md >"${CHECK_DIR}/entry.mjs"
  sed -n '/^\/\* LGTM_HARNESS_START \*\//,/^\/\* LGTM_HARNESS_END \*\//p' plugins/lgtm/skills/review/SKILL.md >"${CHECK_DIR}/harness.mjs"
  node --check "${CHECK_DIR}/entry.mjs"
  node --check "${CHECK_DIR}/harness.mjs"
  rm -rf -- "${CHECK_DIR}"
  git diff --check -- plugins/lgtm/skills/review/SKILL.md plugins/lgtm/README.md plugins/lgtm/.claude-plugin/plugin.json plugins/lgtm/.codex-plugin/plugin.json plugins/lgtm/plugin.yaml .claude-plugin/marketplace.json .agents/plugins/marketplace.json
  rg -n 'parseInvocation|parseAgentResult|buildAggregate|getLocale|createPublicationPlan|renderPreview|publishPlan|JSON\.stringify' plugins/lgtm/skills/review/SKILL.md
  rg -n 'buildPublicationPlan|renderInteractivePreview|renderLocalizedReport|renderAutomationJson|submitReview|resolveThreads' plugins/lgtm/skills/review/SKILL.md
  git diff -- .claude-plugin/marketplace.json .agents/plugins/marketplace.json
  ```

  Expect all commands to exit `0` except the second `rg`, which must exit `1`
  with no output. `npm run validate` must end with exactly `All manifests
  valid.`; it does not typecheck or lint. `npm test` must show
  `# fail 0` and at least 95% line/function coverage. `git diff --check` emits
  nothing. Both `node --check` commands emit nothing, and the first `rg` shows
  every real contract. The final diff contains
  only the `lgtm` entries in both marketplaces; `$schema`, owner, interface,
  policies, `newton`, and `synapse` remain unchanged.

- [ ] **Step 7: Stage only the seven frontmatter paths and commit.**

  ```bash
  git diff --cached --quiet
  git add plugins/lgtm/skills/review/SKILL.md plugins/lgtm/README.md plugins/lgtm/.claude-plugin/plugin.json plugins/lgtm/.codex-plugin/plugin.json plugins/lgtm/plugin.yaml .claude-plugin/marketplace.json .agents/plugins/marketplace.json
  git diff --cached --check
  git diff --cached --name-only
  git commit -m "docs(lgtm): document automated localized reviews"
  ```

  The first command and `git diff --cached --check` exit `0` with no output.
  `git diff --cached --name-only` prints exactly the seven frontmatter paths and
  no `.newton/` or unrelated file. The commit exits `0` and reports
  `docs(lgtm): document automated localized reviews`.
