export const CRITERIA = ['spec', 'security', 'quality', 'patterns', 'performance'] as const;
export type Criterion = (typeof CRITERIA)[number];

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Finding {
  criterion: Criterion;
  severity: Severity;
  path: string;
  line: number;
  side: 'LEFT' | 'RIGHT';
  message: string;
  provenance?: `written-rule:${string}` | `repo-precedent:${string}` | 'general-practice';
}

export interface AgentResult {
  criterion: Criterion;
  findings: Finding[];
  questions: { id: string; text: string; blocks: string[] }[];
}

export const CRITERION_WEIGHTS: Record<Criterion, number> = {
  spec: 55,
  security: 15,
  quality: 12,
  patterns: 10,
  performance: 8,
};

export const SEVERITY_DEDUCTIONS: Record<Severity, number> = {
  critical: 50,
  high: 25,
  medium: 8,
  low: 1,
};
