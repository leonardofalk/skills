import { CRITERIA, SEVERITIES, type AgentResult, type Criterion, type Finding, type Severity } from './types.ts';

export class AgentResultValidationError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(issues.join('\n'));
    this.name = 'AgentResultValidationError';
    this.issues = issues;
  }
}

class Issues {
  readonly list: string[] = [];
  add(msg: string): void {
    this.list.push(msg);
  }
  throwIfAny(): void {
    if (this.list.length > 0) throw new AgentResultValidationError(this.list);
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const PROVENANCE_PREFIXES = ['written-rule:', 'repo-precedent:'] as const;
const CAPPED_SEVERITIES = ['critical', 'high'] as const;

function isValidProvenance(v: unknown): boolean {
  if (v === 'general-practice') return true;
  if (typeof v !== 'string') return false;
  return PROVENANCE_PREFIXES.some((prefix) => v.length > prefix.length && v.startsWith(prefix));
}

function parseFinding(raw: unknown, index: number, issues: Issues): Finding | undefined {
  const where = `findings[${index}]`;
  if (!isRecord(raw)) {
    issues.add(`${where}: must be an object`);
    return undefined;
  }
  let ok = true;
  if (typeof raw.criterion !== 'string' || !(CRITERIA as readonly string[]).includes(raw.criterion)) {
    issues.add(`${where}.criterion: must be one of ${CRITERIA.join(', ')}`);
    ok = false;
  }
  if (typeof raw.severity !== 'string' || !(SEVERITIES as readonly string[]).includes(raw.severity)) {
    issues.add(`${where}.severity: must be one of ${SEVERITIES.join(', ')}`);
    ok = false;
  }
  if (typeof raw.path !== 'string' || raw.path.length === 0) {
    issues.add(`${where}.path: must be a non-empty string`);
    ok = false;
  }
  if (typeof raw.line !== 'number' || !Number.isInteger(raw.line) || raw.line <= 0) {
    issues.add(`${where}.line: must be a positive integer`);
    ok = false;
  }
  if (raw.side !== 'LEFT' && raw.side !== 'RIGHT') {
    issues.add(`${where}.side: must be "LEFT" or "RIGHT"`);
    ok = false;
  }
  if (typeof raw.message !== 'string' || raw.message.length === 0) {
    issues.add(`${where}.message: must be a non-empty string`);
    ok = false;
  }
  if (raw.provenance !== undefined && !isValidProvenance(raw.provenance)) {
    issues.add(
      `${where}.provenance: must be "general-practice" or "written-rule:<text>" / `
      + '"repo-precedent:<text>" with non-empty text',
    );
    ok = false;
  }
  if (ok && raw.provenance === 'general-practice' && (CAPPED_SEVERITIES as readonly string[]).includes(raw.severity as string)) {
    issues.add(`${where}: "general-practice" provenance cannot justify severity "${raw.severity as string}"; capped at "medium" (decision 7)`);
    ok = false;
  }
  if (!ok) return undefined;
  return {
    criterion: raw.criterion as Criterion,
    severity: raw.severity as Severity,
    path: raw.path as string,
    line: raw.line as number,
    side: raw.side as 'LEFT' | 'RIGHT',
    message: raw.message as string,
    ...(raw.provenance !== undefined ? { provenance: raw.provenance as Finding['provenance'] } : {}),
  };
}

function parseQuestion(
  raw: unknown, index: number, issues: Issues,
): { id: string; text: string; blocks: string[] } | undefined {
  const where = `questions[${index}]`;
  if (!isRecord(raw)) {
    issues.add(`${where}: must be an object`);
    return undefined;
  }
  let ok = true;
  if (typeof raw.id !== 'string' || raw.id.length === 0) {
    issues.add(`${where}.id: must be a non-empty string`);
    ok = false;
  }
  if (typeof raw.text !== 'string' || raw.text.length === 0) {
    issues.add(`${where}.text: must be a non-empty string`);
    ok = false;
  }
  const blocks: string[] = [];
  if (!Array.isArray(raw.blocks)) {
    issues.add(`${where}.blocks: must be an array`);
    ok = false;
  } else {
    raw.blocks.forEach((b, bi) => {
      if (typeof b === 'string' && b.length > 0) blocks.push(b);
      else {
        issues.add(`${where}.blocks[${bi}]: must be a non-empty string`);
        ok = false;
      }
    });
  }
  if (!ok) return undefined;
  return { id: raw.id as string, text: raw.text as string, blocks };
}

export function parseAgentResult(raw: unknown): AgentResult {
  const issues = new Issues();
  if (!isRecord(raw)) {
    issues.add('value must be an object');
    issues.throwIfAny();
  }
  const data = raw as Record<string, unknown>;
  if (typeof data.criterion !== 'string' || !(CRITERIA as readonly string[]).includes(data.criterion)) {
    issues.add(`criterion: must be one of ${CRITERIA.join(', ')}`);
  }
  const findings: Finding[] = [];
  if (!Array.isArray(data.findings)) {
    issues.add('findings: must be an array');
  } else {
    data.findings.forEach((f, i) => {
      const parsed = parseFinding(f, i, issues);
      if (parsed !== undefined) findings.push(parsed);
    });
  }
  const questions: AgentResult['questions'] = [];
  if (!Array.isArray(data.questions)) {
    issues.add('questions: must be an array');
  } else {
    data.questions.forEach((q, i) => {
      const parsed = parseQuestion(q, i, issues);
      if (parsed !== undefined) questions.push(parsed);
    });
  }
  const knownIds = new Set(findings.map((_, i) => String(i)));
  if (Array.isArray(data.questions)) {
    data.questions.forEach((q, qi) => {
      if (!isRecord(q) || !Array.isArray(q.blocks)) return;
      q.blocks.forEach((id, bi) => {
        if (typeof id !== 'string' || id.length === 0) return;
        if (!knownIds.has(id)) issues.add(`questions[${qi}].blocks[${bi}]: references unknown finding id "${id}"`);
      });
    });
  }
  issues.throwIfAny();
  return { criterion: data.criterion as Criterion, findings, questions };
}
