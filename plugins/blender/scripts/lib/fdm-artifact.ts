import { lstatSync, mkdirSync, renameSync, type Stats } from "node:fs";
import { posix } from "node:path";
import { FdmContractError, parseHexSha256, type HexSha256 } from "./fdm-contract.ts";

export type ArtifactKindV1 = "mesh-export" | "inspection" | "cut-plan" | "cut-result" | "delivery";
export type FdmJobArtifactRefV1 = Readonly<{
  schemaVersion: 1;
  kind: ArtifactKindV1;
  jobFingerprint: HexSha256;
  sourceGeometryFingerprint: HexSha256;
  path: string;
}>;
type Binding = Readonly<{ jobFingerprint: HexSha256; sourceGeometryFingerprint: HexSha256 }>;
declare const stageBrand: unique symbol;
export type StageHandleV1 = Readonly<{ [stageBrand]: true }>;
type StageState = { outputDirectory: string; directory: string; stageDirectory: string; device: number; inode: number };
const stages = new WeakMap<object, StageState>();
const locations = new Map<ArtifactKindV1, readonly [string, string]>([
  ["mesh-export", ["mesh", "mesh-export.v1.json"]],
  ["inspection", ["inspection", "fdm-inspection.v1.json"]],
  ["cut-plan", ["plan", "fdm-cut-plan.v1.json"]],
  ["cut-result", ["cut", "cut-result.v1.json"]],
  ["delivery", ["delivery", "fdm-delivery.v1.json"]],
]);
const referenceKeys = ["schemaVersion", "kind", "jobFingerprint", "sourceGeometryFingerprint", "path"];
function memberPath(path: string, key: string): string {
  return `${path}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
}
function record(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new FdmContractError("artifact_ref_invalid", path);
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw new FdmContractError("artifact_ref_invalid", memberPath(path, key));
  }
  return value as Record<string, unknown>;
}
function fingerprint(value: unknown, path: string): HexSha256 {
  try { return parseHexSha256(value, path); }
  catch { throw new FdmContractError("fingerprint_invalid", path); }
}
function parseBinding(value: unknown): Binding {
  const input = record(value, "/binding", ["jobFingerprint", "sourceGeometryFingerprint"]);
  return {
    jobFingerprint: fingerprint(input.jobFingerprint, "/binding/jobFingerprint"),
    sourceGeometryFingerprint: fingerprint(input.sourceGeometryFingerprint, "/binding/sourceGeometryFingerprint"),
  };
}
function relativePath(value: unknown, path: string): string {
  if (typeof value !== "string" || /[\\\x00-\x1f\x7f]/u.test(value) || value.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new FdmContractError("path_invalid", path);
  }
  return value;
}
function absoluteOutput(value: unknown, sharedVolume: boolean): string {
  if (typeof value !== "string" || !value.startsWith("/") || (sharedVolume && !/^\/mnt\/[a-z]\//u.test(value))) {
    throw new FdmContractError("path_invalid", "/outputDirectory");
  }
  relativePath(value.slice(1), "/outputDirectory");
  return value;
}
function beneath(outputDirectory: string, path: string, pointer: string): string {
  relativePath(path, pointer);
  const resolved = posix.resolve(outputDirectory, path);
  if (!resolved.startsWith(`${outputDirectory}/`)) throw new FdmContractError("path_invalid", pointer);
  return resolved;
}

export function artifactLocation(kind: unknown, jobFingerprint: unknown): Readonly<{ directory: string; manifest: string }> {
  const location = locations.get(kind as ArtifactKindV1);
  if (!location) throw new FdmContractError("artifact_ref_invalid", "/kind");
  const job = fingerprint(jobFingerprint, "/jobFingerprint");
  const directory = relativePath(`jobs/${job}/${location[0]}`, "/path");
  return Object.freeze({ directory, manifest: relativePath(`${directory}/${location[1]}`, "/path") });
}

export function createFdmJobArtifactRefV1(kind: ArtifactKindV1, binding: Binding): FdmJobArtifactRefV1 {
  const parsed = parseBinding(binding);
  const location = artifactLocation(kind, parsed.jobFingerprint);
  return Object.freeze({ schemaVersion: 1, kind, ...parsed, path: location.manifest });
}

export function parseFdmJobArtifactRefV1(value: unknown, binding: Binding): FdmJobArtifactRefV1 {
  const parsed = parseBinding(binding);
  const input = record(value, "", referenceKeys);
  if (input.schemaVersion !== 1) throw new FdmContractError("artifact_ref_invalid", "/schemaVersion");
  if (!locations.has(input.kind as ArtifactKindV1)) throw new FdmContractError("artifact_ref_invalid", "/kind");
  const jobFingerprint = fingerprint(input.jobFingerprint, "/jobFingerprint");
  const sourceGeometryFingerprint = fingerprint(input.sourceGeometryFingerprint, "/sourceGeometryFingerprint");
  if (jobFingerprint !== parsed.jobFingerprint) throw new FdmContractError("artifact_ref_invalid", "/jobFingerprint");
  if (sourceGeometryFingerprint !== parsed.sourceGeometryFingerprint) throw new FdmContractError("artifact_ref_invalid", "/sourceGeometryFingerprint");
  const path = relativePath(input.path, "/path");
  const kind = input.kind as ArtifactKindV1;
  if (path !== artifactLocation(kind, jobFingerprint).manifest) throw new FdmContractError("artifact_ref_invalid", "/path");
  return Object.freeze({ schemaVersion: 1, kind, jobFingerprint, sourceGeometryFingerprint, path });
}

export function resolveArtifactPath(outputDirectory: string, reference: FdmJobArtifactRefV1): string {
  const output = absoluteOutput(outputDirectory, true);
  const input = record(reference, "", referenceKeys);
  const binding = {
    jobFingerprint: fingerprint(input.jobFingerprint, "/jobFingerprint"),
    sourceGeometryFingerprint: fingerprint(input.sourceGeometryFingerprint, "/sourceGeometryFingerprint"),
  };
  const parsed = parseFdmJobArtifactRefV1(reference, binding);
  return beneath(output, parsed.path, "/path");
}

function stat(path: string): Stats | undefined {
  try { return lstatSync(path); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
function checkAncestors(path: string): void {
  let current = "";
  for (const segment of posix.dirname(path).slice(1).split("/")) {
    current += `/${segment}`;
    const info = stat(current);
    if (info && (!info.isDirectory() || info.isSymbolicLink())) throw new FdmContractError("path_invalid", "/stageDirectory");
  }
}

/** Begin accepts absolute local roots so publication can be tested independently of jobs. */
export function beginArtifactStage(outputDirectory: string, kind: ArtifactKindV1, binding: Binding): StageHandleV1 {
  const output = absoluteOutput(outputDirectory, false);
  const parsed = parseBinding(binding);
  const location = artifactLocation(kind, parsed.jobFingerprint);
  const directory = beneath(output, location.directory, "/directory");
  const stageDirectory = beneath(output, `${location.directory}.next`, "/stageDirectory");
  checkAncestors(stageDirectory);
  if (stat(stageDirectory)) throw new FdmContractError("artifact_conflict", "/stageDirectory");
  if (stat(directory)) throw new FdmContractError("artifact_conflict", "/directory");
  mkdirSync(posix.dirname(stageDirectory), { recursive: true });
  try { mkdirSync(stageDirectory); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new FdmContractError("artifact_conflict", "/stageDirectory");
    throw error;
  }
  const info = lstatSync(stageDirectory);
  const handle = Object.freeze({}) as StageHandleV1;
  stages.set(handle, { outputDirectory: output, directory, stageDirectory, device: info.dev, inode: info.ino });
  return handle;
}

/** Publish only a stage created in this process and never clean up conflicting paths. */
export function publishArtifactStage(handle: StageHandleV1): string {
  const state = handle !== null && typeof handle === "object" ? stages.get(handle) : undefined;
  if (!state) throw new FdmContractError("path_invalid", "/stageDirectory");
  absoluteOutput(state.outputDirectory, false);
  checkAncestors(state.stageDirectory);
  const info = stat(state.stageDirectory);
  if (!info || !info.isDirectory() || info.dev !== state.device || info.ino !== state.inode) throw new FdmContractError("path_invalid", "/stageDirectory");
  if (stat(state.directory)) throw new FdmContractError("artifact_conflict", "/directory");
  renameSync(state.stageDirectory, state.directory);
  stages.delete(handle);
  return state.directory;
}
