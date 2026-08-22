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
