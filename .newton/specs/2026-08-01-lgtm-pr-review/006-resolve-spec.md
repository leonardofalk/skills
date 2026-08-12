---
task: 6
slug: resolve-spec
requires: [3, 5]
status: done
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/spec-sources.ts
  - plugins/lgtm/scripts/resolve-spec.ts
  - plugins/lgtm/tests/spec-sources.test.ts
---

# Task Six — Resolve Spec

Read `000-overview.md` first.

Deterministic script layer that resolves a PR's specification text, with provenance on every piece, from the four sources of overview Decision 9: (a) spec files changed in the PR, (b) the PR body, (c) linked issues, (d) repo-local specs. It only relays human-authored text — code inference produces hypotheses, never evidence; a spec derived from the code makes "does the code match the spec" tautologically true. No spec source at all is a legitimate outcome: `hasSpec: false`, exit 0; Task 012 and the spec agent handle it downstream.

## Interfaces

**Consumes from Task 003 (`scripts/lib/gh.ts` — canonical):**

```ts
export interface GhResult { code: number; stdout: string; stderr: string }
export interface GhRunner { run(args: string[]): GhResult }
export class SpawnGhRunner implements GhRunner { constructor(bin?: string); run(args: string[]): GhResult }
```

Do NOT reuse `parseGhVersion` / `parseGhAuthStatus` / `compareVersions` / `GhVersion` / `GhAuthStatus` or import `preflight.ts` (preflight-only). This task codes against Task 003's `GhResult`/`GhRunner`/`SpawnGhRunner` triad above.

**Consumes from Task 005 (`scripts/fetch-pr.ts` stdout JSON):** the `FetchPrResult` shape. This task reads only `pr.number`, `pr.body`, `pr.headRefOid`, `files[].path`, `files[].status`, so `spec-sources.ts` declares the structural subset `SpecInput` locally rather than importing from `fetch-pr.ts` (`FetchPrResult` stays assignable to it; `lib/` stays free of script-layer imports).

**Produces for Task 012 (`skill-orchestration`):**

- CLI: `node plugins/lgtm/scripts/resolve-spec.ts <fetch-pr-json-path>` — the argument is a file holding `fetch-pr.ts` stdout (Task 012 captures it to a temp file). Run with cwd inside the reviewed repo clone: `gh` resolves `{owner}/{repo}` from cwd and repo-local specs are read from the working tree.
- Exit 0: `ResolveSpecResult` JSON on stdout — also when `hasSpec` is false (no spec is data, not failure). Exit 1 only for unusable input: missing argv, unreadable file, invalid or non-fetch-pr JSON.
- Per-source `gh` failures never abort: each becomes a `notes[]` entry and remaining sources are still gathered (sources are independent; preflight already gated auth).

```ts
export type SpecSourceKind = "pr-spec-file" | "pr-body" | "linked-issue" | "repo-local";
export interface SpecSection { kind: SpecSourceKind; ref: string; text: string }
export interface ResolveSpecResult { sections: SpecSection[]; hasSpec: boolean; notes: string[] }
```

`ref` carries provenance: a repo path, `` `PR #<n> body` ``, or `` `issue #<n>: <url>` ``. Task 012 passes `sections` verbatim to all five criterion agents as spec text with provenance, and `notes` plus `hasSpec` to the spec agent.

**Deterministic discovery rules:**

1. `pr-spec-file`: changed files whose path satisfies `isSpecPath` — ends in `.md` AND (a directory segment is one of `spec/specs/rfc/rfcs/adr/adrs/design/requirements`, case-insensitive, OR the basename matches `/(^|[-_.])(spec|specs|rfc|adr|design|requirements?)([-_.]|$)/i`). Content fetched at `headRefOid` via the contents endpoint; `deleted` files noted, not fetched.
2. `pr-body`: included iff non-empty after trim; quality judgment belongs to the spec agent.
3. `linked-issue`: union of GitHub's linked-issue graph (GraphQL `closingIssuesReferences`, first 20, via `gh api graphql` with `{owner}`/`{repo}` placeholder fields) and `#N` tokens in the PR body outside code spans/fences (fetched via `gh api .../issues/N`; PR refs skipped with a note). Sorted by issue number.
4. `repo-local`: `.md` paths referenced in the PR body or linked-issue bodies (outside code spans, `..` segments rejected) plus the fixed list `SPEC.md`, `SPECIFICATION.md`, `docs/SPEC.md`, `docs/spec.md`, `docs/specification.md` — kept iff the file exists in the working tree and is not changed in the PR (changed files belong to source 1 or the diff itself). Sorted by path.

Section order is fixed: source 1 → 2 → 3 → 4, sorted within each source as above — identical inputs produce byte-identical output.

## Steps

- [ ] **Step 1: Write the failing test file** at `plugins/lgtm/tests/spec-sources.test.ts`:

````ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GhResult, GhRunner } from "../scripts/lib/gh.ts";
import {
  contentsEndpoint, extractIssueRefs, extractMarkdownPathRefs, isSpecPath, resolveSpec,
  type SpecFileSystem, type SpecInput,
} from "../scripts/lib/spec-sources.ts";

const ok = (stdout: string): GhResult => ({ code: 0, stdout, stderr: "" });
const err = (stderr: string): GhResult => ({ code: 1, stdout: "", stderr });

class FakeGh implements GhRunner {
  readonly calls: string[][] = [];
  private readonly respond: (args: string[]) => GhResult;
  constructor(respond: (args: string[]) => GhResult) {
    this.respond = respond;
  }
  run(args: string[]): GhResult { this.calls.push(args); return this.respond(args); }
}

const noFs: SpecFileSystem = {
  exists: () => false,
  read: (path) => { throw new Error(`unexpected read: ${path}`); },
};

const gqlNodes = (nodes: unknown[]): string =>
  JSON.stringify({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes } } } } });

const isGql = (args: string[]): boolean => args[0] === "api" && args[1] === "graphql";

const baseInput = (body: string, files: SpecInput["files"] = []): SpecInput => ({
  pr: { number: 42, body, headRefOid: "abc123" },
  files,
});

test("isSpecPath accepts spec dirs and spec-ish md basenames only", () => {
  assert.equal(isSpecPath("docs/specs/payments.md"), true);
  assert.equal(isSpecPath("rfcs/001-auth.md"), true);
  assert.equal(isSpecPath("notes/payment-spec.md"), true);
  assert.equal(isSpecPath("README.md"), false);
  assert.equal(isSpecPath("specs/schema.ts"), false);
  assert.equal(isSpecPath("docs/respec.md"), false);
});

test("ref extraction and endpoint helpers are deterministic", () => {
  const body = "Fixes #12, closes #7, again #12. Inline `#99` and ```#100``` and color #fff.";
  assert.deepEqual(extractIssueRefs(body), [7, 12]);
  const text = "See docs/DESIGN.md and ./notes/x.md and a/../b.md; docs/DESIGN.md again; `skip/code.md`";
  assert.deepEqual(extractMarkdownPathRefs(text), ["docs/DESIGN.md", "notes/x.md"]);
  assert.equal(
    contentsEndpoint("docs/my spec.md", "abc123"),
    "repos/{owner}/{repo}/contents/docs/my%20spec.md?ref=abc123",
  );
});

test("resolveSpec gathers all four sources in deterministic order with provenance", () => {
  const gh = new FakeGh((args) => {
    if (isGql(args)) {
      return ok(gqlNodes([
        { number: 7, title: "Payments", body: "issue text, see docs/ISSUE-REF.md", url: "https://github.com/o/r/issues/7" },
      ]));
    }
    if (args[0] === "api" && args[2] === "Accept: application/vnd.github.raw") return ok("# payments spec head content");
    return err(`unexpected: ${args.join(" ")}`);
  });
  const onDisk = new Map([
    ["docs/DESIGN.md", "design text"],
    ["docs/ISSUE-REF.md", "issue-linked doc"],
    ["SPEC.md", "root spec"],
  ]);
  const repoFs: SpecFileSystem = { exists: (p) => onDisk.has(p), read: (p) => onDisk.get(p) as string };
  const input = baseInput("Implements payments. Fixes #7. See docs/DESIGN.md.", [
    { path: "docs/specs/pay.md", status: "modified" },
    { path: "docs/specs/old.md", status: "deleted" },
    { path: "src/pay.ts", status: "added" },
  ]);
  const result = resolveSpec(input, gh, repoFs);
  assert.deepEqual(result.sections.map((s) => [s.kind, s.ref]), [
    ["pr-spec-file", "docs/specs/pay.md"], ["pr-body", "PR #42 body"],
    ["linked-issue", "issue #7: https://github.com/o/r/issues/7"],
    ["repo-local", "SPEC.md"], ["repo-local", "docs/DESIGN.md"], ["repo-local", "docs/ISSUE-REF.md"],
  ]);
  assert.equal(result.hasSpec, true);
  assert.equal(result.sections[0].text, "# payments spec head content");
  assert.equal(result.notes.some((n) => n.includes("docs/specs/old.md")), true);
});

test("resolveSpec reports absence of any spec source explicitly", () => {
  const gh = new FakeGh((args) => (isGql(args) ? ok(gqlNodes([])) : err("unexpected")));
  const result = resolveSpec(baseInput("  "), gh, noFs);
  assert.equal(result.hasSpec, false);
  assert.deepEqual(result.sections, []);
  assert.equal(result.notes.some((n) => n.startsWith("no spec source found")), true);
});

test("resolveSpec degrades per source: gql failure noted, body refs via REST, PR refs and bad JSON skipped", () => {
  const gh = new FakeGh((args) => {
    if (isGql(args)) return err("graphql boom");
    const issue = (n: number): boolean => args[1] === `repos/{owner}/{repo}/issues/${n}`;
    if (issue(9)) return ok(JSON.stringify({ title: "Spec issue", body: "details", html_url: "https://github.com/o/r/issues/9" }));
    if (issue(11)) return ok(JSON.stringify({ title: "A PR", body: "", html_url: "u", pull_request: {} }));
    if (issue(13)) return ok("not json");
    return err("unexpected");
  });
  const result = resolveSpec(baseInput("Fixes #9 #11 #13"), gh, noFs);
  assert.deepEqual(result.sections.map((s) => [s.kind, s.ref]), [
    ["pr-body", "PR #42 body"], ["linked-issue", "issue #9: https://github.com/o/r/issues/9"],
  ]);
  assert.equal(result.notes.some((n) => n.includes("linked-issues lookup failed")), true);
  assert.equal(result.notes.some((n) => n.includes("#11")), true);
  assert.equal(result.notes.some((n) => n.includes("#13")), true);
});

test("resolveSpec notes a failed spec-file fetch and invalid graphql JSON", () => {
  const gh = new FakeGh((args) => (isGql(args) ? ok("not json") : err("contents boom")));
  const result = resolveSpec(baseInput("", [{ path: "specs/a.md", status: "modified" }]), gh, noFs);
  assert.deepEqual(result.sections, []);
  assert.equal(result.hasSpec, false);
  assert.equal(result.notes.some((n) => n.includes("specs/a.md") && n.includes("contents boom")), true);
  assert.equal(result.notes.some((n) => n.includes("invalid JSON")), true);
});
````

- [ ] **Step 2: Run the test — expect module-not-found failure.** Command (repo root): `node --test plugins/lgtm/tests/spec-sources.test.ts`. Expected output (essence): the suite fails to load with `Cannot find module '.../plugins/lgtm/scripts/lib/spec-sources.ts'`, `# fail 1`, exit code 1.

- [ ] **Step 3: Implement** `plugins/lgtm/scripts/lib/spec-sources.ts`:

```ts
import type { GhRunner } from "./gh.ts";

export type SpecSourceKind = "pr-spec-file" | "pr-body" | "linked-issue" | "repo-local";

export interface SpecSection {
  kind: SpecSourceKind;
  ref: string; // provenance: repo path, `PR #n body`, or `issue #n: <url>`
  text: string;
}

export interface ResolveSpecResult {
  sections: SpecSection[];
  hasSpec: boolean;
  notes: string[];
}

/** Structural subset of Task 005's FetchPrResult. */
export interface SpecInput {
  pr: { number: number; body: string; headRefOid: string };
  files: Array<{ path: string; status: string }>;
}

export interface SpecFileSystem {
  exists(path: string): boolean;
  read(path: string): string;
}

const SPEC_DIR_SEGMENTS = new Set(["spec", "specs", "rfc", "rfcs", "adr", "adrs", "design", "requirements"]);
const SPEC_BASENAME = /(^|[-_.])(spec|specs|rfc|adr|design|requirements?)([-_.]|$)/i;

export function isSpecPath(path: string): boolean {
  if (!path.toLowerCase().endsWith(".md")) return false;
  const segments = path.split("/");
  if (segments.slice(0, -1).some((dir) => SPEC_DIR_SEGMENTS.has(dir.toLowerCase()))) return true;
  return SPEC_BASENAME.test(segments[segments.length - 1].replace(/\.md$/i, ""));
}

export const WELL_KNOWN_SPEC_PATHS: readonly string[] = [
  "SPEC.md", "SPECIFICATION.md", "docs/SPEC.md", "docs/spec.md", "docs/specification.md",
];

function stripCode(text: string): string {
  return text.replace(/```[\s\S]*?```/g, " ").replace(/`[^`\n]*`/g, " ");
}

export function extractIssueRefs(body: string): number[] {
  const refs = new Set<number>();
  for (const match of stripCode(body).matchAll(/(?:^|[^\w#])#(\d+)\b/g)) refs.add(Number(match[1]));
  return [...refs].sort((a, b) => a - b);
}

export function extractMarkdownPathRefs(text: string): string[] {
  const refs = new Set<string>();
  for (const match of stripCode(text).matchAll(/[A-Za-z0-9_][\w./-]*\.md\b/g)) {
    if (match[0].split("/").includes("..")) continue; // traversal guard: never resolve outside the repo
    refs.add(match[0]);
  }
  return [...refs].sort();
}

export function contentsEndpoint(path: string, ref: string): string {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `repos/{owner}/{repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}`;
}

export const LINKED_ISSUES_QUERY =
  "query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){closingIssuesReferences(first:20){nodes{number title body url}}}}}";

interface LinkedIssue { title: string; body: string; url: string }

function changedSpecSections(input: SpecInput, gh: GhRunner): { sections: SpecSection[]; notes: string[] } {
  const sections: SpecSection[] = [];
  const notes: string[] = [];
  const specFiles = input.files.filter((f) => isSpecPath(f.path)).sort((a, b) => a.path.localeCompare(b.path));
  for (const file of specFiles) {
    if (file.status === "deleted") {
      notes.push(`spec file deleted in PR, no head content: ${file.path}`);
      continue;
    }
    const endpoint = contentsEndpoint(file.path, input.pr.headRefOid);
    const res = gh.run(["api", "-H", "Accept: application/vnd.github.raw", endpoint]);
    if (res.code !== 0) {
      notes.push(`failed to fetch changed spec file ${file.path}: ${res.stderr.trim()}`);
      continue;
    }
    sections.push({ kind: "pr-spec-file", ref: file.path, text: res.stdout });
  }
  return { sections, notes };
}

function linkedIssueMap(input: SpecInput, gh: GhRunner): { issues: Map<number, LinkedIssue>; notes: string[] } {
  const issues = new Map<number, LinkedIssue>();
  const notes: string[] = [];
  const gql = gh.run(["api", "graphql", "-f", `query=${LINKED_ISSUES_QUERY}`,
    "-F", "owner={owner}", "-F", "name={repo}", "-F", `pr=${input.pr.number}`]);
  if (gql.code !== 0) {
    notes.push(`linked-issues lookup failed: ${gql.stderr.trim()}`);
  } else {
    try {
      const nodes = JSON.parse(gql.stdout)?.data?.repository?.pullRequest?.closingIssuesReferences?.nodes ?? [];
      for (const node of nodes) {
        issues.set(node.number, { title: node.title ?? "", body: node.body ?? "", url: node.url ?? "" });
      }
    } catch {
      notes.push("linked-issues lookup returned invalid JSON");
    }
  }
  for (const num of extractIssueRefs(input.pr.body)) {
    if (issues.has(num)) continue;
    const res = gh.run(["api", `repos/{owner}/{repo}/issues/${num}`]);
    if (res.code !== 0) {
      notes.push(`issue #${num} from PR body could not be fetched: ${res.stderr.trim()}`);
      continue;
    }
    try {
      const issue = JSON.parse(res.stdout);
      if (issue.pull_request !== undefined) {
        notes.push(`#${num} in PR body is a pull request, not an issue; skipped`);
        continue;
      }
      issues.set(num, { title: issue.title ?? "", body: issue.body ?? "", url: issue.html_url ?? "" });
    } catch {
      notes.push(`issue #${num} returned invalid JSON; skipped`);
    }
  }
  return { issues, notes };
}

function repoLocalSections(input: SpecInput, issues: Map<number, LinkedIssue>, repo: SpecFileSystem): SpecSection[] {
  const issueText = [...issues.values()].map((issue) => issue.body).join("\n");
  const changed = new Set(input.files.map((file) => file.path));
  const candidates = new Set([
    ...extractMarkdownPathRefs(input.pr.body),
    ...extractMarkdownPathRefs(issueText),
    ...WELL_KNOWN_SPEC_PATHS,
  ]);
  const sections: SpecSection[] = [];
  for (const path of [...candidates].sort()) {
    if (changed.has(path)) continue; // changed files belong to pr-spec-file or to the diff itself
    if (!repo.exists(path)) continue;
    sections.push({ kind: "repo-local", ref: path, text: repo.read(path) });
  }
  return sections;
}

export function resolveSpec(input: SpecInput, gh: GhRunner, repo: SpecFileSystem): ResolveSpecResult {
  const changed = changedSpecSections(input, gh);
  const linked = linkedIssueMap(input, gh);
  const body = input.pr.body.trim();
  const bodySections: SpecSection[] =
    body === "" ? [] : [{ kind: "pr-body", ref: `PR #${input.pr.number} body`, text: body }];
  const issueSections = [...linked.issues.entries()].sort((a, b) => a[0] - b[0]).map(
    ([num, issue]): SpecSection => ({
      kind: "linked-issue",
      ref: `issue #${num}: ${issue.url}`,
      text: `${issue.title}\n\n${issue.body}`.trim(),
    }),
  );
  const sections = [
    ...changed.sections,
    ...bodySections,
    ...issueSections,
    ...repoLocalSections(input, linked.issues, repo),
  ];
  const notes = [...changed.notes, ...linked.notes];
  const finalNotes = sections.length > 0
    ? notes
    : [...notes, "no spec source found: empty PR body, no linked issues, no spec files changed or referenced"];
  return { sections, hasSpec: sections.length > 0, notes: finalNotes };
}
```

- [ ] **Step 4: Run the test — expect pass.** Command (repo root): `node --test plugins/lgtm/tests/spec-sources.test.ts`. Expected output (essence): 6 ✔ lines, `# tests 6` / `# pass 6` / `# fail 0`, exit code 0.

- [ ] **Step 5: Implement the thin CLI** `plugins/lgtm/scripts/resolve-spec.ts` (logic lives in the covered lib; this is process glue):

```ts
import { existsSync, readFileSync } from "node:fs";
import { SpawnGhRunner } from "./lib/gh.ts";
import { resolveSpec, type SpecFileSystem, type SpecInput } from "./lib/spec-sources.ts";

function fail(message: string): never {
  process.stderr.write(`resolve-spec: ${message}\n`);
  process.exit(1);
}

const jsonPath = process.argv[2];
if (jsonPath === undefined) fail("usage: node scripts/resolve-spec.ts <fetch-pr-json-path>");

let input: SpecInput;
try {
  input = JSON.parse(readFileSync(jsonPath, "utf8")) as SpecInput;
} catch (error) {
  fail(`cannot read fetch-pr JSON at ${jsonPath}: ${error instanceof Error ? error.message : String(error)}`);
}
if (typeof input?.pr?.number !== "number" || typeof input?.pr?.body !== "string" || !Array.isArray(input?.files)) {
  fail(`${jsonPath} is not fetch-pr.ts output (missing pr.number, pr.body, or files[])`);
}

const repoFs: SpecFileSystem = { exists: (p) => existsSync(p), read: (p) => readFileSync(p, "utf8") };
const result = resolveSpec(input, new SpawnGhRunner(), repoFs);
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
```

- [ ] **Step 6: Smoke-check the CLI argv contract.** Command (repo root): `node plugins/lgtm/scripts/resolve-spec.ts; echo "exit=$?"`. Expected output:

```
resolve-spec: usage: node scripts/resolve-spec.ts <fetch-pr-json-path>
exit=1
```

- [ ] **Step 7: Coverage scoped to this task's own file.** This task shares dispatch Wave 4 with Task 009 (`000-overview.md`'s wave table: `W4: 006 009`), which is concurrently writing its own new `scripts/lib/**` and `tests/*.test.ts` files — running `npm run test` here could false-fail on that sibling's in-progress files, so scope coverage to the file this task creates:

```bash
node --test --experimental-test-coverage \
  --test-coverage-include='plugins/lgtm/scripts/lib/spec-sources.ts' \
  --test-coverage-lines=95 --test-coverage-functions=95 \
  plugins/lgtm/tests/spec-sources.test.ts
```

Expected: exit 0 — same `6 ✔` summary, then a coverage table for `spec-sources.ts` clearing the 95/95 gate. The tests above exercise every function and nearly every branch, except the failed-lookup branch in `linkedIssueMap`'s per-body-issue loop (`if (res.code !== 0) { notes.push(...); continue; }`, a failed `gh api repos/{owner}/{repo}/issues/<n>` call) — none of the six tests drive that call to a non-zero exit, so it stays uncovered. The repo-wide `npm run validate` + `npm run test` gate runs at plan completion via the `after_work` hook in `000-overview.md`.

- [ ] **Step 8: Report files for staging.** Executors never run git; the orchestrator stages exactly these three files:
  - `plugins/lgtm/scripts/lib/spec-sources.ts`
  - `plugins/lgtm/scripts/resolve-spec.ts`
  - `plugins/lgtm/tests/spec-sources.test.ts`
