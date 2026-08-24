export type LineType = 'context' | 'add' | 'del';

export interface HunkLine {
  type: LineType;
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: HunkLine[];
}

export interface FileDiff {
  path: string;
  oldPath: string | null;
  isDeleted: boolean;
  isBinary: boolean;
  hunks: Hunk[];
  sizeBytes: number;
}

export class HunkParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HunkParseError';
  }
}

// Matches non-renamed files only: the a/<path> and b/<path> halves are byte-identical,
// so a backreference resolves the split without guessing where "a/" ends and "b/" begins.
const GIT_HEADER_RE = /^diff --git a\/(.+) b\/\1$/;
const RENAME_FROM_RE = /^rename from (.+)$/;
const RENAME_TO_RE = /^rename to (.+)$/;
const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseDiff(diffText: string): FileDiff[] {
  if (diffText.trim() === '') return [];
  return diffText
    .split(/(?=^diff --git )/m)
    .filter((block) => block.startsWith('diff --git '))
    .map(parseFileBlock);
}

function parseFileBlock(raw: string): FileDiff {
  const lines = raw.split('\n');
  const headerLine = lines[0];
  const headerMatch = headerLine.match(GIT_HEADER_RE);
  let path: string | null = headerMatch ? headerMatch[1] : null;
  let oldPath: string | null = null;
  let isDeleted = false;
  let isBinary = false;
  const hunks: Hunk[] = [];
  let hunk: Hunk | null = null;
  let oldCursor = 0;
  let newCursor = 0;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];

    const renameFrom = line.match(RENAME_FROM_RE);
    if (renameFrom) {
      oldPath = renameFrom[1];
      continue;
    }
    const renameTo = line.match(RENAME_TO_RE);
    if (renameTo) {
      path = renameTo[1];
      continue;
    }
    if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
      isBinary = true;
      hunk = null;
      continue;
    }
    if (line === '+++ /dev/null') {
      isDeleted = true;
      continue;
    }
    if (line.startsWith('@@ ')) {
      const hunkMatch = line.match(HUNK_HEADER_RE);
      if (!hunkMatch) {
        throw new HunkParseError(`malformed hunk header in "${path ?? headerLine}": "${line}"`);
      }
      const oldStart = Number(hunkMatch[1]);
      const oldLines = hunkMatch[2] === undefined ? 1 : Number(hunkMatch[2]);
      const newStart = Number(hunkMatch[3]);
      const newLines = hunkMatch[4] === undefined ? 1 : Number(hunkMatch[4]);
      hunk = { oldStart, oldLines, newStart, newLines, lines: [] };
      hunks.push(hunk);
      oldCursor = oldStart;
      newCursor = newStart;
      continue;
    }
    if (hunk && line.startsWith(' ')) {
      hunk.lines.push({ type: 'context', oldLine: oldCursor, newLine: newCursor, text: line.slice(1) });
      oldCursor += 1;
      newCursor += 1;
      continue;
    }
    if (hunk && line.startsWith('+')) {
      hunk.lines.push({ type: 'add', oldLine: null, newLine: newCursor, text: line.slice(1) });
      newCursor += 1;
      continue;
    }
    if (hunk && line.startsWith('-')) {
      hunk.lines.push({ type: 'del', oldLine: oldCursor, newLine: null, text: line.slice(1) });
      oldCursor += 1;
      continue;
    }
    if (hunk && line.startsWith('\\')) continue;
    hunk = null;
  }

  if (path === null) {
    throw new HunkParseError(`could not resolve file path from header: "${headerLine}"`);
  }
  return { path, oldPath, isDeleted, isBinary, hunks, sizeBytes: Buffer.byteLength(raw) };
}

export function isCommentable(
  files: FileDiff[],
  path: string,
  line: number,
  side: 'LEFT' | 'RIGHT',
): boolean {
  const file = files.find((f) => f.path === path);
  if (!file || file.isBinary) return false;
  return file.hunks.some((h) =>
    h.lines.some((hl) => (side === 'RIGHT' ? hl.newLine === line : hl.oldLine === line)),
  );
}

export function diffBytes(files: FileDiff[]): Map<string, number> {
  return new Map(files.map((f) => [f.path, f.sizeBytes]));
}
