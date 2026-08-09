import { matchesGlob } from 'node:path';

export type ExclusionCategory =
  | 'lockfile' | 'vendored' | 'build-output' | 'bytecode' | 'generated' | 'snapshot' | 'binary';

const EXCLUSION_GLOBS: Record<Exclude<ExclusionCategory, 'binary'>, string[]> = {
  lockfile: [
    '**/package-lock.json', '**/yarn.lock', '**/pnpm-lock.yaml', '**/npm-shrinkwrap.json',
    '**/bun.lockb', '**/go.sum', '**/poetry.lock', '**/Pipfile.lock', '**/uv.lock',
  ],
  vendored: ['**/node_modules/**', '**/vendor/**', '**/.venv/**', '**/venv/**', '**/site-packages/**'],
  'build-output': [
    '**/dist/**', '**/build/**', '**/out/**', '**/.next/**', '**/coverage/**',
    '**/*.min.js', '**/*.min.css', '**/*.map', '**/*.tsbuildinfo',
  ],
  bytecode: ['**/__pycache__/**', '**/*.pyc', '**/.pytest_cache/**', '**/.mypy_cache/**', '**/.ruff_cache/**'],
  generated: [
    '**/*.pb.go', '**/zz_generated*.go', '**/*_generated.go', '**/*_pb2.py', '**/*_pb2_grpc.py',
    '**/*.pb.ts', '**/*.gen.ts', '**/*.generated.ts', '**/generated/**',
  ],
  snapshot: ['**/__snapshots__/**', '**/*.snap'],
};

const CATEGORY_ORDER = Object.keys(EXCLUSION_GLOBS) as Array<Exclude<ExclusionCategory, 'binary'>>;

/** isBinaryDiff comes from 004's FileDiff.isBinary - git's structural marker, not an extension guess. */
export function excludedCategory(path: string, isBinaryDiff: boolean): ExclusionCategory | null {
  if (isBinaryDiff) return 'binary';
  for (const category of CATEGORY_ORDER) {
    if (EXCLUSION_GLOBS[category].some((glob) => matchesGlob(path, glob))) return category;
  }
  return null;
}

export function isExcluded(path: string, isBinaryDiff: boolean): boolean {
  return excludedCategory(path, isBinaryDiff) !== null;
}
