import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { fingerprintStlBytes, fingerprintStlGeometry } from "../scripts/lib/geometry-fingerprint.ts";

function stl(triangles: number[][]): Buffer {
  const bytes = Buffer.alloc(84 + triangles.length * 50);
  bytes.writeUInt32LE(triangles.length, 80);
  triangles.forEach((triangle, index) => triangle.forEach((value, coordinate) => bytes.writeFloatLE(value, 96 + index * 50 + coordinate * 4)));
  return bytes;
}
const triangle = [1, 0, 0, 0, 2, 0, 0, 0, 3];
const other = [4, 0, 0, 0, 5, 0, 0, 0, 6];
function invalid(bytes: Uint8Array, path: string): void {
  assert.throws(() => fingerprintStlGeometry(bytes), { name: "FdmContractError", code: "fingerprint_invalid", path });
}

test("geometry hashes canonical records with a little-endian count prefix", () => {
  const empty = stl([]);
  assert.equal(fingerprintStlGeometry(empty), createHash("sha256").update(Buffer.alloc(4)).digest("hex"));
  const bytes = stl([triangle]);
  const rotations = [0, 12, 24].map((offset) => {
    const vertices = bytes.subarray(96, 132);
    return Buffer.concat([vertices.subarray(offset), vertices.subarray(0, offset)]);
  }).sort(Buffer.compare);
  const prefix = Buffer.from([1, 0, 0, 0]);
  assert.equal(fingerprintStlGeometry(bytes), createHash("sha256").update(prefix).update(rotations[0]).digest("hex"));
  assert.equal(fingerprintStlBytes(bytes), createHash("sha256").update(bytes).digest("hex"));
});

test("geometry ignores header, normals, attributes, order and cyclic rotation but preserves winding and vertices", () => {
  const original = stl([triangle, other]);
  const rotated = [...triangle.slice(3), ...triangle.slice(0, 3)];
  const twiceRotated = [...triangle.slice(6), ...triangle.slice(0, 6)];
  const variants = [stl([other, triangle]), stl([rotated, other]), stl([twiceRotated, other])];
  for (const index of [0, 79, 84, 95, 132, 133]) {
    const changed = Buffer.from(original);
    changed[index] ^= 1;
    variants.push(changed);
  }
  for (const changed of variants) {
    assert.equal(fingerprintStlGeometry(changed), fingerprintStlGeometry(original));
    assert.notEqual(fingerprintStlBytes(changed), fingerprintStlBytes(original));
  }
  const reversed = [...triangle.slice(0, 3), ...triangle.slice(6), ...triangle.slice(3, 6)];
  for (const changed of [stl([reversed, other]), stl([[2, ...triangle.slice(1)], other])]) {
    assert.notEqual(fingerprintStlGeometry(changed), fingerprintStlGeometry(original));
    assert.notEqual(fingerprintStlBytes(changed), fingerprintStlBytes(original));
  }
});

test("binary STL framing errors have stable exact pointers", () => {
  for (const length of [0, 79]) invalid(new Uint8Array(length), "/header");
  for (const length of [80, 81, 83]) invalid(new Uint8Array(length), "/triangleCount");
  invalid(stl([triangle]).subarray(0, 84), "/triangles/0");
  invalid(stl([triangle]).subarray(0, 133), "/triangles/0");
  invalid(stl([triangle, other]).subarray(0, 183), "/triangles/1");
  invalid(Buffer.concat([stl([]), Buffer.alloc(1)]), "/trailingBytes");
  invalid(Buffer.concat([stl([triangle]), Buffer.alloc(1)]), "/trailingBytes");
  const huge = stl([]);
  huge.writeUInt32LE(0xffffffff, 80);
  invalid(huge, "/triangles/0");
});

test("byte hashing uses exactly the supplied Uint8Array window and accepts arbitrary bytes", () => {
  const bytes = stl([triangle]);
  const padded = Buffer.concat([Buffer.alloc(5, 7), bytes, Buffer.alloc(8, 9)]);
  const window = new Uint8Array(padded.buffer, padded.byteOffset + 5, bytes.length);
  assert.equal(fingerprintStlGeometry(window), fingerprintStlGeometry(bytes));
  assert.equal(fingerprintStlBytes(window), fingerprintStlBytes(bytes));
  assert.equal(fingerprintStlBytes(new Uint8Array()), createHash("sha256").digest("hex"));
});
