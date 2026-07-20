---
task: 7
slug: context-monitor
requires: [4]
status: pending
model: sonnet
effort: medium
files:
  - plugins/newton/scripts/context-estimate.ts
  - plugins/newton/hooks/hooks.json
  - plugins/newton/tests/context-estimate.test.ts
---

# Task Seven — Advisory context monitor (native hook)

Read `000-overview.md` first. Requires Task 4 (`config.ts`).

**Design decision (fixed):** best-effort advisory only. The hook
estimates context usage as `transcript bytes / 4` against an assumed
200k-token window and emits a warning once usage crosses
`context_monitor.warn_at` (default 0.5). It must **never** break a
session: every failure path exits 0 with a note on stderr. The
deterministic lint gates (Task 5) remain the hard guarantee.

**Build-time investigation (bounded):** the hook payload shape is
verified here, not assumed blindly. Claude Code command hooks receive
a JSON payload on stdin that includes `transcript_path` and `cwd`. If
live verification (Step 6) shows different field names, adapt the
payload interface to the observed names in one place and note it in
the commit body. If per-subagent transcripts prove invisible, the
monitor ships session-level only (accepted fallback per the design).

**Interfaces (produced):**

```ts
// context-estimate.ts
export const ASSUMED_CONTEXT_WINDOW_TOKENS = 200000;
export const BYTES_PER_TOKEN_ESTIMATE = 4;
export interface ContextEstimate { estimatedTokens: number; ratio: number; warn: boolean }
export function estimateTranscript(transcriptPath: string, warnAt: number): ContextEstimate;
export function main(): Promise<number>; // reads hook JSON on stdin; always resolves 0
```

- [ ] **Step 1: Write the failing tests**

Create `plugins/newton/tests/context-estimate.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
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
  writeFileSync(join(root, 'newton.yml'), 'context_monitor:\n  warn_at: 0.1\n');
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/context-estimate.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` for `../scripts/context-estimate.ts`.

- [ ] **Step 3: Implement `plugins/newton/scripts/context-estimate.ts`**

```ts
import { statSync } from 'node:fs';
import { loadConfig } from './lib/config.ts';

export const ASSUMED_CONTEXT_WINDOW_TOKENS = 200000;
export const BYTES_PER_TOKEN_ESTIMATE = 4;

export interface ContextEstimate { estimatedTokens: number; ratio: number; warn: boolean }

export function estimateTranscript(transcriptPath: string, warnAt: number): ContextEstimate {
  const bytes = statSync(transcriptPath).size;
  const estimatedTokens = Math.round(bytes / BYTES_PER_TOKEN_ESTIMATE);
  const ratio = estimatedTokens / ASSUMED_CONTEXT_WINDOW_TOKENS;
  return { estimatedTokens, ratio, warn: ratio >= warnAt };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

interface HookPayload { transcript_path?: string; cwd?: string }

export async function main(): Promise<number> {
  try {
    const payload = JSON.parse(await readStdin()) as HookPayload;
    if (typeof payload.transcript_path !== 'string') return 0;
    const config = loadConfig(typeof payload.cwd === 'string' ? payload.cwd : process.cwd());
    const est = estimateTranscript(payload.transcript_path, config.context_monitor.warn_at);
    if (est.warn) {
      const pct = Math.round(est.ratio * 100);
      const message = `newton: estimated context usage ~${pct}% (${est.estimatedTokens} of an assumed ${ASSUMED_CONTEXT_WINDOW_TOKENS}-token window). Consider wrapping up or splitting the work.`;
      process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
    }
    return 0;
  } catch (e) {
    // Advisory hook: never break the session, but never swallow silently either.
    process.stderr.write(`newton context-estimate (advisory): ${(e as Error).message}\n`);
    return 0;
  }
}

if (import.meta.main) {
  main().then((code) => process.exit(code));
}
```

- [ ] **Step 4: Create `plugins/newton/hooks/hooks.json`**

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "command",
            "command": "node ${CLAUDE_PLUGIN_ROOT}/scripts/context-estimate.ts"
          }
        ]
      }
    ]
  }
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/context-estimate.test.ts`
Expected: PASS. Then the full suite:
`node --test plugins/newton/tests/*.test.ts` → PASS.

- [ ] **Step 6: Verify the hook config against the real validator**

Run: `claude plugin validate --strict plugins/newton`
Expected: `✔ Validation passed`. If the validator rejects
`hooks/hooks.json`, adapt the JSON to the field names its error
message demands (this is the bounded investigation from the header —
adjust only the JSON schema, not the script contract) and re-run
until it passes. Record any adaptation in the commit body.

- [ ] **Step 7: Commit**

```bash
git add plugins/newton/scripts/context-estimate.ts plugins/newton/hooks/hooks.json plugins/newton/tests/context-estimate.test.ts
git commit -m "$(cat <<'EOF'
feat: add advisory context monitor hook and estimator

Transcript-bytes/4 estimate against an assumed 200k window; warns via
systemMessage above newton.yml warn_at; every failure path exits 0.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
