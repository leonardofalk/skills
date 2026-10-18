import { createHash } from 'node:crypto';

export function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`sdlc: ${message}`);
}

export function object(value: unknown): Record<string, any> {
  requireThat(value !== null && typeof value === 'object' && !Array.isArray(value), 'expected an object');
  return value as Record<string, any>;
}

export function text(value: unknown, label = 'text'): string {
  requireThat(typeof value === 'string' && value.trim().length > 0, `${label} must be nonempty`);
  return value;
}

export function strings(value: unknown, label: string, nonempty = true): string[] {
  requireThat(Array.isArray(value), `${label} must be an array`);
  const result = value.map((entry) => text(entry, label));
  requireThat(!nonempty || result.length > 0, `${label} must not be empty`);
  requireThat(new Set(result).size === result.length, `${label} must be unique`);
  return result;
}

export function issueKey(value: unknown): string {
  const key = text(value, 'issue');
  requireThat(/^[A-Z][A-Z0-9_]*-[1-9]\d*$/.test(key), 'issue must be a Jira key, e.g. TEAM-123');
  return key;
}

export function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
  }
  requireThat(value !== undefined, 'undefined is not JSON');
  return JSON.stringify(value);
}

export interface CheckCommand { id: string; command: string; args: string[] }
export interface Profile {
  schemaVersion: 1;
  team: string;
  locale: string;
  repository: string;
  githubHost: string;
  requireCi: boolean;
  ciChecks: string[];
  jira: { projectKey: string; baseUrl: string; tools: Record<string, string>; states: Record<string, string> };
  roles: Record<'product' | 'design' | 'engineering' | 'qa', string>;
  gates: { ready: string[]; review: string[]; done: string[] };
  checks: CheckCommand[];
}

export function parseProfile(input: unknown): Profile {
  const p = object(input);
  requireThat(p.schemaVersion === 1, 'unsupported profile schemaVersion');
  text(p.team, 'team'); text(p.locale, 'locale');
  requireThat(/^[\w.-]+\/[\w.-]+$/.test(text(p.repository)), 'repository must be owner/name');
  requireThat(/^[a-zA-Z0-9.-]+$/.test(text(p.githubHost)), 'githubHost must be a hostname');
  requireThat(typeof p.requireCi === 'boolean', 'requireCi must be boolean');
  strings(p.ciChecks, 'ciChecks', p.requireCi);
  const jira = object(p.jira);
  requireThat(/^[A-Z][A-Z0-9_]*$/.test(text(jira.projectKey)), 'invalid Jira projectKey');
  const url = new URL(text(jira.baseUrl));
  requireThat(url.protocol === 'https:' && !url.username && !url.password, 'Jira baseUrl must be HTTPS without credentials');
  const tools = object(jira.tools);
  text(tools.readIssue, 'jira.tools.readIssue');
  for (const tool of Object.values(tools)) text(tool, 'MCP tool name');
  const states = object(jira.states);
  for (const key of ['ready', 'inProgress', 'inReview', 'done']) text(states[key], `jira.states.${key}`);
  for (const role of ['product', 'design', 'engineering', 'qa']) text(object(p.roles)[role], `roles.${role}`);
  for (const gate of ['ready', 'review', 'done']) strings(object(p.gates)[gate], `gates.${gate}`);
  requireThat(Array.isArray(p.checks) && p.checks.length > 0, 'checks must not be empty');
  const ids: string[] = [];
  for (const raw of p.checks) {
    const check = object(raw);
    ids.push(text(check.id, 'check.id'));
    text(check.command, 'check.command');
    requireThat(Array.isArray(check.args) && check.args.every((arg: unknown) => typeof arg === 'string'), 'check.args must be strings');
  }
  strings(ids, 'check ids');
  return structuredClone(p) as Profile;
}

export interface Snapshot { issue: string; url: string; updatedAt: string; fingerprint: string }
export function snapshot(input: unknown, profile: Profile): Snapshot {
  const raw = object(input);
  const issue = issueKey(raw.issue);
  requireThat(issue.startsWith(`${profile.jira.projectKey}-`), 'issue belongs to another Jira project');
  const url = new URL(text(raw.url));
  requireThat(url.origin === new URL(profile.jira.baseUrl).origin && !url.username && !url.password, 'issue URL belongs to another Jira site');
  const updatedAt = text(raw.updatedAt);
  requireThat(Number.isFinite(Date.parse(updatedAt)), 'updatedAt must be a timestamp');
  object(raw.content);
  return { issue, url: url.href, updatedAt, fingerprint: hash(canonical(raw.content)) };
}

export type Mode = 'refine' | 'develop' | 'learn';
export type Phase = 'context' | 'refinement' | 'planning' | 'implementation' | 'verification' | 'pull_request' | 'ready' | 'completed';
export interface Decision { id: string; question: string; critical: boolean; answer?: string; actor?: string; reference?: string }
export interface Evidence { id: string; kind: 'check' | 'acceptance' | 'review' | 'gate'; outcome: 'passed' | 'failed' | 'pending'; reference: string; summary: string; head: string | null; criteria: string[] }
export interface Operation { id: string; kind: string; fingerprint: string; payload: unknown; sourceFingerprint: string; status: 'pending' | 'confirmed'; reference?: string }
export interface Run {
  schemaVersion: 1; revision: number; issue: string; repository: string; profileHash: string; mode: Mode; phase: Phase;
  source: Snapshot; pendingSource: Snapshot | null; branch: string; head: string | null;
  criteria: string[]; decisions: Decision[]; artifacts: Record<string, { path: string; hash: string }>;
  evidence: Evidence[]; failures: Record<string, number>; blocker: string | null;
  pr: { number: number; url: string; head: string; draft: boolean } | null;
  operations: Operation[]; history: { at: string; event: string; detail: string }[];
}

export function parseRun(input: unknown): Run {
  const run = object(input);
  requireThat(run.schemaVersion === 1 && Number.isInteger(run.revision) && run.revision >= 0, 'invalid run version');
  issueKey(run.issue);
  requireThat(['refine', 'develop', 'learn'].includes(run.mode), 'invalid run mode');
  requireThat(['context', 'refinement', 'planning', 'implementation', 'verification', 'pull_request', 'ready', 'completed'].includes(run.phase), 'invalid run phase');
  const phases = run.mode === 'refine' ? ['context', 'refinement', 'completed']
    : run.mode === 'learn' ? ['context', 'completed'] : ['context', 'refinement', 'planning', 'implementation', 'verification', 'pull_request', 'ready'];
  requireThat(phases.includes(run.phase), 'run phase exceeds its activity scope');
  for (const key of ['criteria', 'decisions', 'evidence', 'operations', 'history']) requireThat(Array.isArray(run[key]), `invalid run.${key}`);
  object(run.source); object(run.artifacts); object(run.failures);
  text(run.repository); text(run.profileHash); text(run.branch);
  return run as Run;
}
