import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { estimateTranscript, ASSUMED_CONTEXT_WINDOW_TOKENS } from '../scripts/context-estimate.ts';

function transcriptOfBytes(n: number): string {
  const dir = mkdtempSync(join(tmpdir(), 'newton-ctx-'));
  const path = join(dir, 'transcript.jsonl');
  writeFileSync(path, 'x'.repeat(n));
  return path;
}

test('estimateTranscript computes tokens, ratio and warn flag', () => {
  const path = transcriptOfBytes(400_000); // ~100k tokens = 50% of 200k
  const est = estimateTranscript(path, 0.5);
  assert.equal(est.estimatedTokens, 100_000);
  assert.equal(est.ratio, 100_000 / ASSUMED_CONTEXT_WINDOW_TOKENS);
  assert.equal(est.warn, true); // ratio 0.5 >= warnAt 0.5
  assert.equal(estimateTranscript(path, 0.9).warn, false);
});

const CLI = new URL('../scripts/context-estimate.ts', import.meta.url).pathname;

function runHook(input: string): { stdout: string; status: number } {
  const stdout = execFileSync(process.execPath, [CLI], { encoding: 'utf8', input });
  return { stdout, status: 0 }; // execFileSync throws on non-zero exit
}

test('emits a systemMessage warning above the threshold', () => {
  const root = mkdtempSync(join(tmpdir(), 'newton-ctx-root-'));
  mkdirSync(join(root, '.newton'), { recursive: true });
  writeFileSync(join(root, '.newton', 'config.json'), JSON.stringify({ context_monitor: { warn_at: 0.1 } }));
  const path = transcriptOfBytes(100_000); // 25k tokens = 12.5% >= 10%
  const { stdout } = runHook(JSON.stringify({ transcript_path: path, cwd: root }));
  const payload = JSON.parse(stdout);
  assert.match(payload.systemMessage, /estimated context usage ~1[23]%/);
});

test('stays silent below the threshold', () => {
  const path = transcriptOfBytes(1_000);
  const { stdout } = runHook(JSON.stringify({ transcript_path: path, cwd: tmpdir() }));
  assert.equal(stdout, '');
});

test('exits 0 quietly when payload is empty, malformed, or points nowhere', () => {
  for (const input of ['', 'not json', '{}', JSON.stringify({ transcript_path: '/nonexistent/t.jsonl' })]) {
    const { status } = runHook(input);
    assert.equal(status, 0);
  }
});
