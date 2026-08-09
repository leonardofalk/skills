import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentResult, Criterion, Finding, Severity } from '../scripts/lib/types.ts';
import { fingerprint, marker } from '../scripts/lib/fingerprint.ts';
import { buildAggregate, AggregateError, type AggregateInput } from '../scripts/aggregate.ts';

function finding(criterion: Criterion, severity: Severity, overrides: Partial<Finding> = {}): Finding {
  return {
    criterion,
    severity,
    path: 'src/example.ts',
    line: 1,
    side: 'RIGHT',
    message: `${severity} finding in ${criterion}`,
    ...overrides,
  };
}

function agentResult(criterion: Criterion, findings: Finding[]): AgentResult {
  return { criterion, findings, questions: [] };
}

function input(overrides: Partial<AggregateInput> = {}): AggregateInput {
  return { results: [], existingComments: [], unverifiedCount: 0, ...overrides };
}

test('buildAggregate scores each criterion independently and computes the weighted total', () => {
  const output = buildAggregate(input({ results: [agentResult('spec', [finding('spec', 'medium')])] }));
  assert.equal(output.perCriterion.spec, 92);
  assert.equal(output.perCriterion.security, 100);
  assert.equal(output.total, 95.6);
  assert.equal(output.verdict, 'APPROVE');
});

test('buildAggregate blocks approval when unverifiedCount is nonzero even with a perfect score', () => {
  const output = buildAggregate(input({ unverifiedCount: 1 }));
  assert.equal(output.total, 100);
  assert.equal(output.verdict, 'COMMENT');
  assert.equal(output.unverified, 1);
});

test('buildAggregate excludes low-severity findings from toPost and overflow entirely', () => {
  const output = buildAggregate(input({ results: [agentResult('spec', [finding('spec', 'low')])] }));
  assert.deepEqual(output.toPost, []);
  assert.deepEqual(output.overflow, []);
});

test('buildAggregate caps toPost at 25 and preserves order among equal severities in overflow', () => {
  const thirty = Array.from({ length: 30 }, (_, i) =>
    finding('spec', 'medium', { path: `src/file-${i}.ts`, message: `finding ${i}` }),
  );
  const output = buildAggregate(input({ results: [agentResult('spec', thirty)] }));
  assert.equal(output.toPost.length, 25);
  assert.equal(output.overflow.length, 5);
  assert.equal(output.toPost[0]!.message, 'finding 0');
  assert.equal(output.overflow[0]!.message, 'finding 25');
});

test('buildAggregate orders toPost by descending severity: critical, then high, then medium', () => {
  const findings = [finding('spec', 'medium'), finding('spec', 'critical'), finding('spec', 'low'), finding('spec', 'high')];
  const output = buildAggregate(input({ results: [agentResult('spec', findings)] }));
  assert.deepEqual(output.toPost.map((f) => f.severity), ['critical', 'high', 'medium']);
});

test('buildAggregate: a finding with an existing comment still scores and blocks, but is never reposted; a fixed finding resolves', () => {
  const stillOpen = finding('spec', 'high');
  const stillBlocked = buildAggregate(input({
    results: [agentResult('spec', [stillOpen])],
    existingComments: [`prior review note\n${marker(fingerprint(stillOpen))}`],
  }));
  // Score/verdict run pre-suppression: the deduction and the high-severity APPROVE
  // block both still apply even though this finding already has a posted comment.
  assert.equal(stillBlocked.perCriterion.spec, 75);
  assert.equal(stillBlocked.verdict, 'COMMENT');
  // Comment selection runs post-suppression: never repost a finding with a live comment.
  assert.deepEqual(stillBlocked.toPost, []);
  assert.deepEqual(stillBlocked.toResolve, []);

  const fixed = finding('spec', 'high', { path: 'src/other.ts' });
  const resolved = buildAggregate(input({ results: [], existingComments: [marker(fingerprint(fixed))] }));
  assert.deepEqual(resolved.toResolve, [fingerprint(fixed)]);
});

test('buildAggregate throws AggregateError for malformed input', () => {
  assert.throws(() => buildAggregate(input({ results: 'nope' as unknown as AgentResult[] })), AggregateError);
  assert.throws(() => buildAggregate(input({ existingComments: 'nope' as unknown as string[] })), AggregateError);
  assert.throws(() => buildAggregate(input({ unverifiedCount: -1 })), AggregateError);
});

const CLI = new URL('../scripts/aggregate.ts', import.meta.url).pathname;

test('CLI reads an AggregateInput JSON file and prints the AggregateOutput JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lgtm-aggregate-'));
  const path = join(dir, 'input.json');
  writeFileSync(path, JSON.stringify(input({ results: [agentResult('spec', [finding('spec', 'medium')])] })));
  const out = execFileSync(process.execPath, [CLI, path], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.total, 95.6);
  assert.equal(parsed.verdict, 'APPROVE');
});

test('CLI exits 2 on usage errors', () => {
  assert.throws(
    () => execFileSync(process.execPath, [CLI], { encoding: 'utf8', stdio: 'pipe' }),
    (e: unknown) => (e as { status: number }).status === 2,
  );
});
