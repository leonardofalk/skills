---
task: 1
slug: findings-contract
requires: []
status: done
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/types.ts
  - plugins/lgtm/scripts/lib/validate-findings.ts
  - plugins/lgtm/tests/validate-findings.test.ts
---

# Task One — Findings contract and result validator

Read `000-overview.md` first — "Findings contract", "Scoring model",
"Criterion charters", and decisions 6-10. This task has no
dependencies (`requires: []`) and produces the single point of
coupling for the whole plugin: five criterion subagents each emit one
`AgentResult` as JSON, `aggregate.ts` (008) scores it, `dedupe.ts`
(007) fingerprints it, `submit-review` (009) anchors it against diff
hunks. Every later task imports `types.ts`, and whichever task
consumes raw agent output also imports `validate-findings.ts`.

Paths below are relative to `plugins/lgtm/` unless stated otherwise.

The validator sits at a system boundary: an `AgentResult` arrives as
untrusted JSON from a model-driven subagent, not data this plugin
already controls. Validate every field, assume nothing about shape,
and fail with every problem found in one throw rather than the first
one hit — mirror `plugins/newton/scripts/lib/plan.ts`'s
`Issues`/`throwIfAny` aggregate-per-run pattern; `plugins/newton/scripts/lib/dag.ts`'s
`validateReferences` is the precedent for the cross-reference check
below. `lgtm` shares no runtime code with `newton` (decision 1) —
reimplement this pattern locally, do not import from `plugins/newton/`.

**Interfaces (produced — every later task imports these exact
names):**

```ts
// types.ts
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

// validate-findings.ts
export class AgentResultValidationError extends Error { readonly issues: string[] }
export function parseAgentResult(raw: unknown): AgentResult;
```

`Finding`/`AgentResult`/`Criterion`/`Severity` are copied verbatim
from the overview's "Findings contract" — no discriminated union, no
renamed fields, no extracted `Question` interface, even though that
would read cleaner. Downstream tasks are sized against this exact
shape. `CRITERION_WEIGHTS` is the "W" column of "Criterion charters"
(sums to 100 — task 008's scorer depends on that); `SEVERITY_DEDUCTIONS`
is the "Scoring model" table with the sign flipped to a positive
magnitude.

**Design decisions this task resolves (not spelled out verbatim in
the overview, needed to make the validator concrete):**

1. **Finding identity.** `Finding` has no `id`, yet
   `questions[].blocks: string[]` "lists the finding ids that stay
   `unverified` until the question is answered." Resolution: a
   finding's id is the stringified zero-based index of its position
   in that *same* `AgentResult.findings` array (`"0"`, `"1"`, ...).
   Scope is per-`AgentResult`: a question can only block findings its
   own agent emitted in the same payload, matching decision 11 (only
   agents that raised questions get re-dispatched, so re-dispatch is
   always local to one agent's own findings). This identity scheme is
   sound only because `parseAgentResult` never returns a partial
   `findings` array: on success every input finding parsed cleanly, so
   raw-index and returned-index always agree; on any failure the whole
   call throws instead of returning a shorter, reindexed array.
2. **Decision 7's cap rejects, it does not rewrite.** A finding with
   `provenance: 'general-practice'` and `severity: 'critical'`/`'high'`
   is invalid input — reject it, don't silently downgrade to
   `'medium'`. Downgrading would hide a criterion agent inflating
   "general practice" opinions into blocking severities; a hard
   validation failure is what lets the dispatcher notice and correct
   the prompt.
3. **No cross-check of `AgentResult.criterion` against each
   `Finding.criterion`.** Both are validated independently against
   `CRITERIA`, but findings are not required to match their enclosing
   result's criterion — reconciling one agent's findings against
   another's charter is deduping/aggregation's job (007/008), not an
   input-shape concern.
4. **Blocks cross-reference reads the raw `questions` array, not the
   parsed one.** A question whose `id`/`text` fails validation still
   gets each non-empty-string `blocks` entry checked against known
   finding ids, so field-shape and cross-reference issues land in the
   same single throw (Step 1's aggregation test depends on this).

**Constraint reminder:** no TypeScript parameter properties, no enums
(erased incorrectly under `node --experimental-strip-types`), `.ts`
import specifiers with the extension, ESM only. Never mutate an input
or a partially-built object — build each validated `Finding` as one
fresh object literal, using a conditional spread for the optional
`provenance` key instead of assigning it after construction.

- [ ] **Step 1: Write the failing tests**

Create `plugins/lgtm/tests/validate-findings.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CRITERION_WEIGHTS, SEVERITY_DEDUCTIONS } from '../scripts/lib/types.ts';
import { parseAgentResult, AgentResultValidationError } from '../scripts/lib/validate-findings.ts';

const VALID_FINDING = {
  criterion: 'spec', severity: 'medium', path: 'src/a.ts', line: 12, side: 'RIGHT',
  message: 'Missing validation for the query parameter.',
};

test('parseAgentResult accepts a minimal result with no findings or questions', () => {
  const result = parseAgentResult({ criterion: 'security', findings: [], questions: [] });
  assert.deepEqual(result, { criterion: 'security', findings: [], questions: [] });
});

test('parseAgentResult accepts findings with every provenance shape', () => {
  const result = parseAgentResult({
    criterion: 'patterns',
    findings: [
      { ...VALID_FINDING, provenance: 'written-rule:AGENTS.md#L4' },
      { ...VALID_FINDING, provenance: 'repo-precedent:src/b.ts#L9' },
      { ...VALID_FINDING, severity: 'low', provenance: 'general-practice' },
    ],
    questions: [],
  });
  assert.equal(result.findings.length, 3);
  assert.equal(result.findings[2].provenance, 'general-practice');
});

test('parseAgentResult accepts a question that blocks valid finding indices', () => {
  const result = parseAgentResult({
    criterion: 'spec',
    findings: [VALID_FINDING, VALID_FINDING],
    questions: [{ id: 'q1', text: 'Which store backs this?', blocks: ['0', '1'] }],
  });
  assert.deepEqual(result.questions, [{ id: 'q1', text: 'Which store backs this?', blocks: ['0', '1'] }]);
});

test('parseAgentResult omits provenance entirely when the input has none', () => {
  const result = parseAgentResult({ criterion: 'spec', findings: [VALID_FINDING], questions: [] });
  assert.equal('provenance' in result.findings[0], false);
});

const topLevelBad: Array<[string, unknown]> = [
  ['null', null],
  ['array', []],
  ['string', 'nope'],
  ['number', 5],
  ['missing criterion', { findings: [], questions: [] }],
  ['unknown criterion', { criterion: 'style', findings: [], questions: [] }],
  ['findings not an array', { criterion: 'spec', findings: {}, questions: [] }],
  ['questions not an array', { criterion: 'spec', findings: [], questions: {} }],
];
for (const [name, input] of topLevelBad) {
  test(`parseAgentResult rejects ${name}`, () => {
    assert.throws(() => parseAgentResult(input), AgentResultValidationError);
  });
}

test('parseAgentResult rejects a finding entry that is not an object', () => {
  assert.throws(
    () => parseAgentResult({ criterion: 'spec', findings: ['nope'], questions: [] }),
    AgentResultValidationError,
  );
});

const findingBad: Array<[string, Record<string, unknown>]> = [
  ['unknown criterion', { ...VALID_FINDING, criterion: 'style' }],
  ['unknown severity', { ...VALID_FINDING, severity: 'severe' }],
  ['non-LEFT/RIGHT side', { ...VALID_FINDING, side: 'BOTH' }],
  ['non-integer line', { ...VALID_FINDING, line: 1.5 }],
  ['zero line', { ...VALID_FINDING, line: 0 }],
  ['negative line', { ...VALID_FINDING, line: -3 }],
  ['empty path', { ...VALID_FINDING, path: '' }],
  ['empty message', { ...VALID_FINDING, message: '' }],
  ['provenance not a string', { ...VALID_FINDING, provenance: 42 }],
  ['provenance with no known prefix', { ...VALID_FINDING, provenance: 'vibes:trust-me' }],
  ['provenance prefix with empty suffix', { ...VALID_FINDING, provenance: 'written-rule:' }],
  ['general-practice capped at medium: critical rejected',
    { ...VALID_FINDING, severity: 'critical', provenance: 'general-practice' }],
  ['general-practice capped at medium: high rejected',
    { ...VALID_FINDING, severity: 'high', provenance: 'general-practice' }],
];
for (const [name, finding] of findingBad) {
  test(`parseAgentResult rejects a finding with ${name}`, () => {
    assert.throws(
      () => parseAgentResult({ criterion: 'spec', findings: [finding], questions: [] }),
      AgentResultValidationError,
    );
  });
}

test('parseAgentResult accepts general-practice provenance at medium and low severity', () => {
  for (const severity of ['medium', 'low']) {
    assert.doesNotThrow(() => parseAgentResult({
      criterion: 'spec', findings: [{ ...VALID_FINDING, severity, provenance: 'general-practice' }], questions: [],
    }));
  }
});

test('parseAgentResult rejects a question entry that is not an object', () => {
  assert.throws(
    () => parseAgentResult({ criterion: 'spec', findings: [], questions: [42] }),
    AgentResultValidationError,
  );
});

const questionBad: Array<[string, Record<string, unknown>]> = [
  ['empty id', { id: '', text: 'why?', blocks: [] }],
  ['empty text', { id: 'q1', text: '', blocks: [] }],
  ['blocks not an array', { id: 'q1', text: 'why?', blocks: 'zero' }],
  ['blocks entry not a string', { id: 'q1', text: 'why?', blocks: [0] }],
  ['blocks entry an empty string', { id: 'q1', text: 'why?', blocks: [''] }],
];
for (const [name, question] of questionBad) {
  test(`parseAgentResult rejects a question with ${name}`, () => {
    assert.throws(
      () => parseAgentResult({ criterion: 'spec', findings: [VALID_FINDING], questions: [question] }),
      AgentResultValidationError,
    );
  });
}

test('parseAgentResult rejects a question that blocks an out-of-range finding id', () => {
  assert.throws(
    () => parseAgentResult({
      criterion: 'spec', findings: [VALID_FINDING], questions: [{ id: 'q1', text: 'why?', blocks: ['1'] }],
    }),
    AgentResultValidationError,
  );
});

test('parseAgentResult rejects a question that blocks a non-numeric finding id', () => {
  assert.throws(
    () => parseAgentResult({
      criterion: 'spec', findings: [VALID_FINDING], questions: [{ id: 'q1', text: 'why?', blocks: ['first'] }],
    }),
    AgentResultValidationError,
  );
});

test('parseAgentResult aggregates every issue into one throw instead of stopping at the first', () => {
  try {
    parseAgentResult({
      criterion: 'style',
      findings: [{ ...VALID_FINDING, severity: 'severe', path: '' }],
      questions: [{ id: '', text: 'why?', blocks: ['9'] }],
    });
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e instanceof AgentResultValidationError);
    const text = (e as AgentResultValidationError).issues.join('\n');
    for (const needle of ['criterion:', 'severity', 'path', 'id:', 'unknown finding id']) {
      assert.match(text, new RegExp(needle));
    }
    assert.ok((e as AgentResultValidationError).issues.length >= 4);
  }
});

test('CRITERION_WEIGHTS matches the charter table and sums to 100', () => {
  assert.deepEqual(CRITERION_WEIGHTS, { spec: 55, security: 15, quality: 12, patterns: 10, performance: 8 });
  assert.equal(Object.values(CRITERION_WEIGHTS).reduce((a, b) => a + b, 0), 100);
});

test('SEVERITY_DEDUCTIONS matches the scoring model table', () => {
  assert.deepEqual(SEVERITY_DEDUCTIONS, { critical: 50, high: 25, medium: 8, low: 1 });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/lgtm/tests/validate-findings.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` (neither `types.ts` nor
`validate-findings.ts` exists yet).

- [ ] **Step 3: Create `plugins/lgtm/scripts/lib/types.ts`**

Exactly the `types.ts` block from **Interfaces** above, as a complete
file (no additions, no omissions).

- [ ] **Step 4: Implement `plugins/lgtm/scripts/lib/validate-findings.ts`**

```ts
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
```

- [ ] **Step 5: Run tests to verify they pass**

Run:

```bash
node --test --experimental-test-coverage \
  --test-coverage-include='plugins/lgtm/scripts/lib/**' \
  --test-coverage-lines=95 --test-coverage-functions=95 \
  "plugins/lgtm/tests/validate-findings.test.ts"
```

Expected: PASS — all tests, 0 failures, lines and functions coverage
both ≥ 95% for `plugins/lgtm/scripts/lib/**`. Do not rely on the root
`npm run test` script here — it currently globs only
`plugins/newton/tests/*.test.ts` and covers only
`plugins/newton/scripts/lib/**`; task 002 widens both to include
`plugins/lgtm/`. Until then, the scoped command above is the only way
to enforce the coverage gate on these two files.

- [ ] **Step 6: Hand off files for staging**

This task's executor does not run git commands. Once Steps 1–5 are complete and the tests in Step 5 pass with lines and functions coverage both ≥ 95%, the orchestrator stages exactly the files listed in this task's frontmatter:

- `plugins/lgtm/scripts/lib/types.ts`
- `plugins/lgtm/scripts/lib/validate-findings.ts`
- `plugins/lgtm/tests/validate-findings.test.ts`
