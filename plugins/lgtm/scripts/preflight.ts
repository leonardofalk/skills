import {
  SpawnGhRunner,
  parseGhVersion,
  parseGhAuthStatus,
  compareVersions,
  type GhRunner,
  type GhVersion,
} from './lib/gh.ts';

export const MIN_GH_VERSION: GhVersion = { major: 2, minor: 55, patch: 0 };
const REQUIRED_HOST = 'github.com';
const REQUIRED_SCOPE = 'repo';

export interface PreflightResult {
  ok: boolean;
  message?: string;
}

function versionLabel(v: GhVersion): string {
  return `${v.major}.${v.minor}.${v.patch}`;
}

/** Runs the gh CLI gate: binary present, version >= minVersion, a github.com host authenticated, and its token carries the repo scope. */
export function runPreflightChecks(runner: GhRunner, minVersion: GhVersion = MIN_GH_VERSION): PreflightResult {
  const versionResult = runner.run(['--version']);
  if (versionResult.code !== 0) {
    return {
      ok: false,
      message: `lgtm: gh CLI not found on PATH (exit ${versionResult.code}). Install it from https://cli.github.com/ and retry.`,
    };
  }
  const version = parseGhVersion(versionResult.stdout);
  if (version === null) {
    return {
      ok: false,
      message: `lgtm: could not parse "gh --version" output: ${versionResult.stdout.trim() || '(empty)'}`,
    };
  }
  if (compareVersions(version, minVersion) < 0) {
    return {
      ok: false,
      message: `lgtm: gh CLI ${versionLabel(version)} is older than the minimum required ${versionLabel(minVersion)}. Upgrade with your package manager or https://cli.github.com/.`,
    };
  }

  const authResult = runner.run(['auth', 'status']);
  if (authResult.code !== 0) {
    return {
      ok: false,
      message: `lgtm: no GitHub host is authenticated. Run "gh auth login" and retry. (${authResult.stderr.trim()})`,
    };
  }
  const github = parseGhAuthStatus(authResult.stdout).find((s) => s.host === REQUIRED_HOST);
  if (github === undefined) {
    return {
      ok: false,
      message: `lgtm: no authenticated account found for ${REQUIRED_HOST}. Run "gh auth login --hostname ${REQUIRED_HOST}" and retry.`,
    };
  }
  if (!github.scopes.includes(REQUIRED_SCOPE)) {
    return {
      ok: false,
      message: `lgtm: the ${REQUIRED_HOST} token for account ${github.account} is missing the "${REQUIRED_SCOPE}" scope (has: ${github.scopes.join(', ') || 'none'}). Run "gh auth refresh -h ${REQUIRED_HOST} -s ${REQUIRED_SCOPE}" and retry.`,
    };
  }
  return { ok: true };
}

export function main(runner: GhRunner = new SpawnGhRunner()): number {
  const result = runPreflightChecks(runner);
  if (result.ok) {
    process.stdout.write('lgtm: gh preflight OK\n');
    return 0;
  }
  process.stderr.write(`${result.message}\n`);
  return 1;
}

if (import.meta.main) process.exit(main());
