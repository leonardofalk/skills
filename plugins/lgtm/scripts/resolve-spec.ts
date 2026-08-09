import { existsSync, readFileSync } from 'node:fs';
import { SpawnGhRunner } from './lib/gh.ts';
import { resolveSpec, type SpecFileSystem, type SpecInput } from './lib/spec-sources.ts';

function fail(message: string): never {
  process.stderr.write(`resolve-spec: ${message}\n`);
  process.exit(1);
}

const jsonPath = process.argv[2];
if (jsonPath === undefined) fail('usage: node scripts/resolve-spec.ts <fetch-pr-json-path>');

let input: SpecInput;
try {
  input = JSON.parse(readFileSync(jsonPath, 'utf8')) as SpecInput;
} catch (error) {
  fail(`cannot read fetch-pr JSON at ${jsonPath}: ${error instanceof Error ? error.message : String(error)}`);
}
if (typeof input?.pr?.number !== 'number' || typeof input?.pr?.body !== 'string' || !Array.isArray(input?.files)) {
  fail(`${jsonPath} is not fetch-pr.ts output (missing pr.number, pr.body, or files[])`);
}

const repoFs: SpecFileSystem = { exists: (p) => existsSync(p), read: (p) => readFileSync(p, 'utf8') };
const result = resolveSpec(input, new SpawnGhRunner(), repoFs);
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
