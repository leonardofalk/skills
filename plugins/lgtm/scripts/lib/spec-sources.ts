import type { GhRunner } from './gh.ts';

export type SpecSourceKind = 'pr-spec-file' | 'pr-body' | 'linked-issue' | 'repo-local';

export interface SpecSection {
  kind: SpecSourceKind;
  ref: string; // provenance: repo path, `PR #n body`, or `issue #n: <url>`
  text: string;
}

export interface ResolveSpecResult {
  sections: SpecSection[];
  hasSpec: boolean;
  notes: string[];
}

/** Structural subset of Task 005's FetchPrResult. */
export interface SpecInput {
  pr: { number: number; body: string; headRefOid: string };
  files: Array<{ path: string; status: string }>;
}

export interface SpecFileSystem {
  exists(path: string): boolean;
  read(path: string): string;
}

const SPEC_DIR_SEGMENTS = new Set(['spec', 'specs', 'rfc', 'rfcs', 'adr', 'adrs', 'design', 'requirements']);
const SPEC_BASENAME = /(^|[-_.])(spec|specs|rfc|adr|design|requirements?)([-_.]|$)/i;

export function isSpecPath(path: string): boolean {
  if (!path.toLowerCase().endsWith('.md')) return false;
  const segments = path.split('/');
  if (segments.slice(0, -1).some((dir) => SPEC_DIR_SEGMENTS.has(dir.toLowerCase()))) return true;
  return SPEC_BASENAME.test(segments[segments.length - 1].replace(/\.md$/i, ''));
}

export const WELL_KNOWN_SPEC_PATHS: readonly string[] = [
  'SPEC.md', 'SPECIFICATION.md', 'docs/SPEC.md', 'docs/spec.md', 'docs/specification.md',
];

function stripCode(text: string): string {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
}

export function extractIssueRefs(body: string): number[] {
  const refs = new Set<number>();
  for (const match of stripCode(body).matchAll(/(?:^|[^\w#])#(\d+)\b/g)) refs.add(Number(match[1]));
  return [...refs].sort((a, b) => a - b);
}

export function extractMarkdownPathRefs(text: string): string[] {
  const refs = new Set<string>();
  for (const match of stripCode(text).matchAll(/[A-Za-z0-9_][\w./-]*\.md\b/g)) {
    if (match[0].split('/').includes('..')) continue; // traversal guard: never resolve outside the repo
    refs.add(match[0]);
  }
  return [...refs].sort();
}

export function contentsEndpoint(path: string, ref: string): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return `repos/{owner}/{repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}`;
}

export const LINKED_ISSUES_QUERY =
  'query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){closingIssuesReferences(first:20){nodes{number title body url}}}}}';

interface LinkedIssue { title: string; body: string; url: string }

function changedSpecSections(input: SpecInput, gh: GhRunner): { sections: SpecSection[]; notes: string[] } {
  const sections: SpecSection[] = [];
  const notes: string[] = [];
  const specFiles = input.files.filter((f) => isSpecPath(f.path)).sort((a, b) => a.path.localeCompare(b.path));
  for (const file of specFiles) {
    if (file.status === 'deleted') {
      notes.push(`spec file deleted in PR, no head content: ${file.path}`);
      continue;
    }
    const endpoint = contentsEndpoint(file.path, input.pr.headRefOid);
    const res = gh.run(['api', '-H', 'Accept: application/vnd.github.raw', endpoint]);
    if (res.code !== 0) {
      notes.push(`failed to fetch changed spec file ${file.path}: ${res.stderr.trim()}`);
      continue;
    }
    sections.push({ kind: 'pr-spec-file', ref: file.path, text: res.stdout });
  }
  return { sections, notes };
}

function linkedIssueMap(input: SpecInput, gh: GhRunner): { issues: Map<number, LinkedIssue>; notes: string[] } {
  const issues = new Map<number, LinkedIssue>();
  const notes: string[] = [];
  const gql = gh.run(['api', 'graphql', '-f', `query=${LINKED_ISSUES_QUERY}`,
    '-F', 'owner={owner}', '-F', 'name={repo}', '-F', `pr=${input.pr.number}`]);
  if (gql.code !== 0) {
    notes.push(`linked-issues lookup failed: ${gql.stderr.trim()}`);
  } else {
    try {
      const nodes = JSON.parse(gql.stdout)?.data?.repository?.pullRequest?.closingIssuesReferences?.nodes ?? [];
      for (const node of nodes) {
        issues.set(node.number, { title: node.title ?? '', body: node.body ?? '', url: node.url ?? '' });
      }
    } catch {
      notes.push('linked-issues lookup returned invalid JSON');
    }
  }
  for (const num of extractIssueRefs(input.pr.body)) {
    if (issues.has(num)) continue;
    const res = gh.run(['api', `repos/{owner}/{repo}/issues/${num}`]);
    if (res.code !== 0) {
      notes.push(`issue #${num} from PR body could not be fetched: ${res.stderr.trim()}`);
      continue;
    }
    try {
      const issue = JSON.parse(res.stdout);
      if (issue.pull_request !== undefined) {
        notes.push(`#${num} in PR body is a pull request, not an issue; skipped`);
        continue;
      }
      issues.set(num, { title: issue.title ?? '', body: issue.body ?? '', url: issue.html_url ?? '' });
    } catch {
      notes.push(`issue #${num} returned invalid JSON; skipped`);
    }
  }
  return { issues, notes };
}

function repoLocalSections(input: SpecInput, issues: Map<number, LinkedIssue>, repo: SpecFileSystem): SpecSection[] {
  const issueText = [...issues.values()].map((issue) => issue.body).join('\n');
  const changed = new Set(input.files.map((file) => file.path));
  const candidates = new Set([
    ...extractMarkdownPathRefs(input.pr.body),
    ...extractMarkdownPathRefs(issueText),
    ...WELL_KNOWN_SPEC_PATHS,
  ]);
  const sections: SpecSection[] = [];
  for (const path of [...candidates].sort()) {
    if (changed.has(path)) continue; // changed files belong to pr-spec-file or to the diff itself
    if (!repo.exists(path)) continue;
    sections.push({ kind: 'repo-local', ref: path, text: repo.read(path) });
  }
  return sections;
}

export function resolveSpec(input: SpecInput, gh: GhRunner, repo: SpecFileSystem): ResolveSpecResult {
  const changed = changedSpecSections(input, gh);
  const linked = linkedIssueMap(input, gh);
  const body = input.pr.body.trim();
  const bodySections: SpecSection[] =
    body === '' ? [] : [{ kind: 'pr-body', ref: `PR #${input.pr.number} body`, text: body }];
  const issueSections = [...linked.issues.entries()].sort((a, b) => a[0] - b[0]).map(
    ([num, issue]): SpecSection => ({
      kind: 'linked-issue',
      ref: `issue #${num}: ${issue.url}`,
      text: `${issue.title}\n\n${issue.body}`.trim(),
    }),
  );
  const sections = [
    ...changed.sections,
    ...bodySections,
    ...issueSections,
    ...repoLocalSections(input, linked.issues, repo),
  ];
  const notes = [...changed.notes, ...linked.notes];
  const finalNotes = sections.length > 0
    ? notes
    : [...notes, 'no spec source found: empty PR body, no linked issues, no spec files changed or referenced'];
  return { sections, hasSpec: sections.length > 0, notes: finalNotes };
}
