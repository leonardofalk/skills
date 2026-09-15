import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { artifactLocation, beginArtifactStage, createFdmJobArtifactRefV1, parseFdmJobArtifactRefV1, publishArtifactStage, resolveArtifactPath } from "../scripts/lib/fdm-artifact.ts";

const binding = { jobFingerprint: "a".repeat(64), sourceGeometryFingerprint: "b".repeat(64) };
const root = `jobs/${binding.jobFingerprint}`;
const mappings = [
  ["mesh-export", "mesh", "mesh-export.v1.json"],
  ["inspection", "inspection", "fdm-inspection.v1.json"],
  ["cut-plan", "plan", "fdm-cut-plan.v1.json"],
  ["cut-result", "cut", "cut-result.v1.json"],
  ["delivery", "delivery", "fdm-delivery.v1.json"],
] as const;
function error(fn: () => unknown, code: string, path: string): void {
  assert.throws(fn, { name: "FdmContractError", code, path });
}
function temporary(run: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "fdm-artifact-"));
  try { run(directory); } finally { rmSync(directory, { recursive: true, force: true }); }
}

test("all artifact locations and immutable references match the five-field contract", () => {
  for (const [kind, directory, manifest] of mappings) {
    const location = artifactLocation(kind, binding.jobFingerprint);
    assert.deepEqual(location, { directory: `${root}/${directory}`, manifest: `${root}/${directory}/${manifest}` });
    assert.ok(Object.isFrozen(location));
    const ref = createFdmJobArtifactRefV1(kind, binding);
    assert.deepEqual(ref, { schemaVersion: 1, kind, ...binding, path: location.manifest });
    assert.ok(Object.isFrozen(ref));
    const input = { ...ref };
    const parsed = parseFdmJobArtifactRefV1(input, binding);
    assert.notEqual(parsed, input);
    assert.ok(Object.isFrozen(parsed));
    input.path = "changed";
    assert.equal(parsed.path, location.manifest);
    assert.equal(resolveArtifactPath("/mnt/c/output", ref), `/mnt/c/output/${location.manifest}`);
  }
});

test("location rejects malformed direct kind and job inputs without coercion", () => {
  for (const kind of [undefined, null, {}, 1, "mesh", "toString", "__proto__"]) error(() => artifactLocation(kind, binding.jobFingerprint), "artifact_ref_invalid", "/kind");
  for (const fingerprint of [undefined, null, 1, {}, "A".repeat(64), "a".repeat(63), "a".repeat(65)]) error(() => artifactLocation("delivery", fingerprint), "fingerprint_invalid", "/jobFingerprint");
});

test("bindings reject unknown, missing and malformed members", () => {
  const ref = createFdmJobArtifactRefV1("mesh-export", binding);
  for (const call of [(value: unknown) => createFdmJobArtifactRefV1("mesh-export", value), (value: unknown) => parseFdmJobArtifactRefV1(ref, value)]) {
    for (const value of [null, [], 1]) error(() => call(value), "artifact_ref_invalid", "/binding");
    error(() => call({ ...binding, "x~/": 1 }), "artifact_ref_invalid", "/binding/x~0~1");
    for (const key of ["jobFingerprint", "sourceGeometryFingerprint"]) {
      const missing = { ...binding };
      delete missing[key];
      error(() => call(missing), "fingerprint_invalid", `/binding/${key}`);
      error(() => call({ ...binding, [key]: "bad" }), "fingerprint_invalid", `/binding/${key}`);
    }
  }
});

test("reference parser enforces exact keys, schema, kind and fingerprint lineage", () => {
  const ref = createFdmJobArtifactRefV1("mesh-export", binding);
  for (const value of [null, [], false]) error(() => parseFdmJobArtifactRefV1(value, binding), "artifact_ref_invalid", "");
  error(() => parseFdmJobArtifactRefV1({ ...ref, "extra~/": 0 }, binding), "artifact_ref_invalid", "/extra~0~1");
  for (const key of Object.keys(ref)) {
    const missing = { ...ref };
    delete missing[key];
    const code = key.endsWith("Fingerprint") ? "fingerprint_invalid" : key === "path" ? "path_invalid" : "artifact_ref_invalid";
    error(() => parseFdmJobArtifactRefV1(missing, binding), code, `/${key}`);
  }
  error(() => parseFdmJobArtifactRefV1({ ...ref, schemaVersion: 2 }, binding), "artifact_ref_invalid", "/schemaVersion");
  error(() => parseFdmJobArtifactRefV1({ ...ref, kind: "other" }, binding), "artifact_ref_invalid", "/kind");
  for (const key of ["jobFingerprint", "sourceGeometryFingerprint"]) {
    error(() => parseFdmJobArtifactRefV1({ ...ref, [key]: "invalid" }, binding), "fingerprint_invalid", `/${key}`);
    error(() => parseFdmJobArtifactRefV1({ ...ref, [key]: "c".repeat(64) }, binding), "artifact_ref_invalid", `/${key}`);
  }
  error(() => parseFdmJobArtifactRefV1({ ...ref, path: `${root}/mesh/wrong.json` }, binding), "artifact_ref_invalid", "/path");
});

test("unsafe relative paths and output roots are rejected with exact pointers", () => {
  const ref = createFdmJobArtifactRefV1("mesh-export", binding);
  for (const path of [undefined, 42, "", "/absolute", "../sibling/file", "jobs//file", "jobs/./file", "jobs/../file", "jobs\\file", "jobs/\0file", "jobs/\rfile", "jobs/\nfile", "jobs/\tfile", "jobs/\x7ffile", "/mnt/c/output-sibling/file"]) {
    error(() => parseFdmJobArtifactRefV1({ ...ref, path }, binding), "path_invalid", "/path");
    error(() => resolveArtifactPath("/mnt/c/output", { ...ref, path }), "path_invalid", "/path");
  }
  for (const output of [undefined, 42, "", "/tmp/output", "/mnt/C/output", "/mnt/c", "/mnt/c/", "/mnt/c//output", "/mnt/c/./output", "/mnt/c/../output", "/mnt/c/o\\ut", "/mnt/c/o\0ut", "/mnt/c/o\rut", "/mnt/c/o\nut", "/mnt/c/o\tut"]) error(() => resolveArtifactPath(output, ref), "path_invalid", "/outputDirectory");
  error(() => resolveArtifactPath("/mnt/c/output", null), "artifact_ref_invalid", "");
  error(() => resolveArtifactPath("/mnt/c/output", { ...ref, path: `${root}/mesh-other/file` }), "artifact_ref_invalid", "/path");
});

test("each newly created stage publishes only via its opaque handle", () => {
  temporary((output) => {
    for (const [kind, directory] of mappings) {
      const handle = beginArtifactStage(output, kind, binding);
      assert.ok(Object.isFrozen(handle));
      const stage = join(output, root, `${directory}.next`);
      const final = join(output, root, directory);
      assert.ok(existsSync(stage));
      writeFileSync(join(stage, "sentinel"), "stage content");
      assert.equal(publishArtifactStage(handle), final);
      assert.equal(existsSync(stage), false);
      assert.equal(readFileSync(join(final, "sentinel"), "utf8"), "stage content");
      error(() => publishArtifactStage(handle), "path_invalid", "/stageDirectory");
    }
  });
  for (const fake of [undefined, null, "stage.next", {}, Object.freeze({})]) error(() => publishArtifactStage(fake), "path_invalid", "/stageDirectory");
});

test("pre-existing stages and final directories preserve exact sentinel bytes", () => {
  for (const [kind, directory] of mappings) {
    for (const stageExists of [true, false]) temporary((output) => {
      const existing = join(output, root, `${directory}${stageExists ? ".next" : ""}`);
      mkdirSync(existing, { recursive: true });
      const sentinel = Buffer.from([0, 255, 13, 10, 42]);
      writeFileSync(join(existing, "sentinel"), sentinel);
      error(() => beginArtifactStage(output, kind, binding), "artifact_conflict", stageExists ? "/stageDirectory" : "/directory");
      assert.deepEqual(readFileSync(join(existing, "sentinel")), sentinel);
      assert.equal(existsSync(join(output, root, `${directory}${stageExists ? "" : ".next"}`)), false);
    });
  }
});

test("publication rechecks final collisions, missing and replaced stages", () => {
  temporary((output) => {
    const handle = beginArtifactStage(output, "cut-result", binding);
    const final = join(output, root, "cut");
    mkdirSync(final);
    writeFileSync(join(final, "sentinel"), "keep");
    error(() => publishArtifactStage(handle), "artifact_conflict", "/directory");
    assert.equal(readFileSync(join(final, "sentinel"), "utf8"), "keep");
    assert.ok(existsSync(`${final}.next`));
  });
  temporary((output) => {
    const handle = beginArtifactStage(output, "delivery", binding);
    const stage = join(output, root, "delivery.next");
    renameSync(stage, `${stage}.moved`);
    error(() => publishArtifactStage(handle), "path_invalid", "/stageDirectory");
    mkdirSync(stage);
    error(() => publishArtifactStage(handle), "path_invalid", "/stageDirectory");
  });
});

test("stage creation validates roots, kinds, bindings and rejects symlink ancestors", () => {
  for (const output of [null, "relative", "/tmp//out", "/tmp/../out", "/tmp/out\n", "/"]) error(() => beginArtifactStage(output, "delivery", binding), "path_invalid", "/outputDirectory");
  temporary((output) => {
    error(() => beginArtifactStage(output, "bad", binding), "artifact_ref_invalid", "/kind");
    error(() => beginArtifactStage(output, "delivery", { ...binding, jobFingerprint: "bad" }), "fingerprint_invalid", "/binding/jobFingerprint");
    const outside = join(output, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(output, "jobs"));
    error(() => beginArtifactStage(output, "delivery", binding), "path_invalid", "/stageDirectory");
    assert.equal(existsSync(join(outside, binding.jobFingerprint)), false);
  });
  temporary((output) => {
    const handle = beginArtifactStage(output, "delivery", binding);
    const jobs = join(output, "jobs");
    renameSync(jobs, `${jobs}.original`);
    symlinkSync(`${jobs}.original`, jobs);
    error(() => publishArtifactStage(handle), "path_invalid", "/stageDirectory");
  });
});
