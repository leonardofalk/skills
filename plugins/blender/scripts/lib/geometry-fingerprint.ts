import { createHash } from "node:crypto";
import { FdmContractError, type HexSha256 } from "./fdm-contract.ts";

/** Hash every supplied byte, including the STL header, normals and attributes. */
export function fingerprintStlBytes(stlBytes: Uint8Array): HexSha256 {
  return createHash("sha256").update(stlBytes).digest("hex") as HexSha256;
}

/** Canonicalize triangle order and cyclic vertex order while preserving winding. */
export function fingerprintStlGeometry(stlBytes: Uint8Array): HexSha256 {
  const bytes = Buffer.from(stlBytes.buffer, stlBytes.byteOffset, stlBytes.byteLength);
  if (bytes.length < 80) throw new FdmContractError("fingerprint_invalid", "/header");
  if (bytes.length < 84) throw new FdmContractError("fingerprint_invalid", "/triangleCount");
  const triangleCount = bytes.readUInt32LE(80);
  const expectedLength = 84 + triangleCount * 50;
  if (bytes.length < expectedLength) {
    throw new FdmContractError("fingerprint_invalid", `/triangles/${Math.floor((bytes.length - 84) / 50)}`);
  }
  if (bytes.length > expectedLength) throw new FdmContractError("fingerprint_invalid", "/trailingBytes");
  const records: Buffer[] = [];
  for (let index = 0; index < triangleCount; index += 1) {
    const start = 96 + index * 50;
    const vertices = bytes.subarray(start, start + 36);
    let canonical = vertices;
    for (const offset of [12, 24]) {
      const rotated = Buffer.concat([vertices.subarray(offset), vertices.subarray(0, offset)]);
      if (Buffer.compare(rotated, canonical) < 0) canonical = rotated;
    }
    records.push(canonical);
  }
  records.sort(Buffer.compare);
  const hash = createHash("sha256").update(bytes.subarray(80, 84));
  for (const record of records) hash.update(record);
  return hash.digest("hex") as HexSha256;
}
