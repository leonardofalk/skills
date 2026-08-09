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

test("resolveSpec merges graphql and REST-resolved issues, sorting multiple entries despite a failed REST lookup", () => {
  const gh = new FakeGh((args) => {
    if (isGql(args)) {
      return ok(gqlNodes([
        { number: 5, title: "Auth fix", body: "auth details", url: "https://github.com/o/r/issues/5" },
      ]));
    }
    const issue = (n: number): boolean => args[1] === `repos/{owner}/{repo}/issues/${n}`;
    if (issue(8)) {
      return ok(JSON.stringify({ title: "Billing bug", body: "billing details", html_url: "https://github.com/o/r/issues/8" }));
    }
    if (issue(20)) return err("not found");
    return err(`unexpected: ${args.join(" ")}`);
  });
  const result = resolveSpec(baseInput("Fixes #5, #8 and #20."), gh, noFs);
  assert.deepEqual(result.sections.map((s) => [s.kind, s.ref]), [
    ["pr-body", "PR #42 body"],
    ["linked-issue", "issue #5: https://github.com/o/r/issues/5"],
    ["linked-issue", "issue #8: https://github.com/o/r/issues/8"],
  ]);
  assert.equal(result.sections[1].text, "Auth fix\n\nauth details");
  assert.equal(result.sections[2].text, "Billing bug\n\nbilling details");
  assert.equal(result.notes.some((n) => n.includes("#20") && n.includes("not found")), true);
});
