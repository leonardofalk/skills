import { spawnSync } from 'node:child_process';

export interface GhResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface GhRunner {
  run(args: string[]): GhResult;
}

/** Exit code returned by run() when the binary itself could not be spawned (mirrors the shell's own "command not found" convention). */
export const GH_NOT_FOUND = 127;

/** Real GhRunner backed by spawnSync. `bin` defaults to "gh" but is injectable so tests never spawn the real gh binary. */
export class SpawnGhRunner implements GhRunner {
  private readonly bin: string;

  constructor(bin: string = 'gh') {
    this.bin = bin;
  }

  run(args: string[]): GhResult {
    const proc = spawnSync(this.bin, args, { encoding: 'utf8' });
    if (proc.error) {
      return { code: GH_NOT_FOUND, stdout: '', stderr: proc.error.message };
    }
    return { code: proc.status ?? GH_NOT_FOUND, stdout: proc.stdout ?? '', stderr: proc.stderr ?? '' };
  }
}

export interface GhVersion {
  major: number;
  minor: number;
  patch: number;
}

const VERSION_RE = /^gh version (\d+)\.(\d+)\.(\d+)/;

/** Parses the first line of `gh --version` output (e.g. "gh version 2.63.0 (2025-01-01)"). Returns null when the text does not match. */
export function parseGhVersion(stdout: string): GhVersion | null {
  const match = VERSION_RE.exec(stdout);
  if (match === null) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

/** Negative when a < b, positive when a > b, zero when equal. Compares major, then minor, then patch. */
export function compareVersions(a: GhVersion, b: GhVersion): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

export interface GhAuthStatus {
  host: string;
  account: string;
  scopes: string[];
}

const HOST_ACCOUNT_RE = /Logged in to (\S+) account (\S+)/g;
const SCOPES_RE = /Token scopes:\s*(.*)/;

/** Parses `gh auth status` stdout into one entry per authenticated host block; returns [] when no host is logged in. */
export function parseGhAuthStatus(stdout: string): GhAuthStatus[] {
  const matches = [...stdout.matchAll(HOST_ACCOUNT_RE)];
  return matches.map((match, i) => {
    const start = match.index ?? 0;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? stdout.length) : stdout.length;
    const block = stdout.slice(start, end);
    const scopesMatch = SCOPES_RE.exec(block);
    const scopes = scopesMatch === null
      ? []
      : scopesMatch[1]
          .split(',')
          .map((s) => s.trim().replace(/^'|'$/g, ''))
          .filter((s) => s.length > 0);
    return { host: match[1], account: match[2], scopes };
  });
}
