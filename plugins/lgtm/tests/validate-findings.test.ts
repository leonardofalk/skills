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
