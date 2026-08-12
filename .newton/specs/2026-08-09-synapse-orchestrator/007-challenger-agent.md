---
task: 7
slug: challenger-agent
requires: [2]
status: done
model: opus
effort: high
skills: []
files:
  - plugins/synapse/skills/brainstorm/references/challenger-prompt.md
  - plugins/synapse/scripts/lib/challenger-loop.ts
  - plugins/synapse/tests/challenger-loop.test.ts
---

# Task Seven — Challenger agent

Read `000-overview.md` first.

Decision 9 plays the "user" role in `newton:brainstorm` with two
independent subagents per question: `newton:brainstorm` itself
(unchanged) and a "challenger" that sees only the question, the
recommended answer, and the source issue text — not the reasoning that
produced the recommendation. Decision 10 caps challenger pushback at 2
rounds per question, and 2 rounds on the final overview-approval pass,
mirroring `plan.rewrite_attempts: 2` already in `.newton/config.json`.
This task ships the two pieces that adversarial loop needs. It does
**not** build the loop itself — that is task 8 (`synapse:brainstorm`,
not yet written), which is the only future consumer of both files
below.

This task has two deliverables of a genuinely different kind, and each
gets a different verification approach:

- `challenger-loop.ts` is deterministic, stateful bookkeeping code —
  it gets a full TDD cycle (failing test, implementation, passing test
  under the repo's 95%/95% coverage gate).
- `challenger-prompt.md` is a prose prompt template consumed by an LLM
  agent, not by the type checker or a test runner. Prompt files aren't
  unit-testable, so it gets no test file and no TDD step, only one
  step that writes its full content — the same treatment task 006 gave
  `SKILL.md`.

Task 001 (already merged into this task's `requires` transitively via
task 2) scaffolded `plugins/synapse/` with valid Claude/Codex plugin
manifests. `plugins/synapse/skills/brainstorm/` does not exist yet —
this task creates `plugins/synapse/skills/brainstorm/references/` for
the first time, ahead of task 8, which will later add
`plugins/synapse/skills/brainstorm/SKILL.md` alongside it. This task
creates no other file in that directory and does not touch
`SKILL.md`.

## Interfaces

### `plugins/synapse/scripts/lib/challenger-loop.ts`

```ts
export const DEFAULT_MAX_CHALLENGE_ROUNDS = 2;

export class ChallengeTracker {
  constructor(maxRounds?: number);
  shouldChallenge(questionKey: string): boolean;
  recordRound(questionKey: string): void;
  roundsSoFar(questionKey: string): number;
}
```

`ChallengeTracker` does **not** call any LLM or agent — it is pure
bookkeeping, a per-key round counter with a cap. `maxRounds` defaults
to `DEFAULT_MAX_CHALLENGE_ROUNDS` (`2`, per Decision 10) when the
constructor argument is omitted. `shouldChallenge(key)` returns
`roundsSoFar(key) < maxRounds`. `recordRound(key)` increments that
key's counter, starting from `0` for a key never seen before.
`roundsSoFar(key)` returns `0` for any key that has never been passed
to `recordRound`.

Task 8 is the actual caller of this class, in two ways: once per
brainstorm question, keyed by that question's own identifier, to cap
per-question pushback at `DEFAULT_MAX_CHALLENGE_ROUNDS`; and a second
time on the final overview-approval pass, calling
`tracker.shouldChallenge('__overview_approval__')` and
`tracker.recordRound('__overview_approval__')` against the exact same
fixed key, reusing the same `ChallengeTracker` class with no
subclassing or special-casing. This task ships the bookkeeping only —
no orchestration logic, no prompt dispatch, no knowledge of what a
"question" or an "overview" is. That wiring belongs to task 8.

Constraint reminder (matching every other script in this repo): no
TypeScript parameter properties, no enums, `.ts` import specifiers
keep their extension, ESM only. `ChallengeTracker` owns and mutates
only its own private internal state (an internal `Map`); it never
mutates a value passed in from outside, consistent with the repo's
immutability rule for shared/external data.

### `plugins/synapse/skills/brainstorm/references/challenger-prompt.md`

A slot-fill prompt template, following the exact `{{slot}}` convention
used by `plugins/newton/skills/plan/references/writer-prompt.md`: a
one-line "fill every slot, send the result as the prompt" instruction,
a `---` separator, then the literal prompt body with `{{...}}`
placeholders left unresolved for the caller to substitute. Task 8 is
the only consumer: it fills exactly three slots per challenger call —
`{{question}}` (the exact question `newton:brainstorm` asked),
`{{recommended_answer}}` (the recommended answer plus its rationale,
as stated — never the reasoning trail that produced it), and
`{{seed_idea}}` (the seed `DemandItem` from task 2, rendered as plain
text: `title`, then `body`, then each entry of `comments` in order —
`ref` and `url` are not rendered into this slot). The filled template
becomes the challenger subagent's entire prompt; task 8 parses the
subagent's reply for one of exactly two literal prefixes, `ACCEPT:` or
`COUNTER:`, and never receives a third shape or a question back.

## Steps

- [ ] **Step 1: Write the failing test**

  Create `plugins/synapse/tests/challenger-loop.test.ts` with exactly
  this content:

  ```ts
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { ChallengeTracker, DEFAULT_MAX_CHALLENGE_ROUNDS } from '../scripts/lib/challenger-loop.ts';

  test('DEFAULT_MAX_CHALLENGE_ROUNDS is 2', () => {
    assert.equal(DEFAULT_MAX_CHALLENGE_ROUNDS, 2);
  });

  test('a fresh tracker allows challenging an unseen key', () => {
    const tracker = new ChallengeTracker();
    assert.equal(tracker.shouldChallenge('q1'), true);
  });

  test('roundsSoFar on an unseen key is 0', () => {
    const tracker = new ChallengeTracker();
    assert.equal(tracker.roundsSoFar('q1'), 0);
  });

  test('a tracker built with the default maxRounds allows exactly DEFAULT_MAX_CHALLENGE_ROUNDS rounds', () => {
    const tracker = new ChallengeTracker();
    for (let round = 0; round < DEFAULT_MAX_CHALLENGE_ROUNDS; round += 1) {
      assert.equal(tracker.shouldChallenge('q1'), true);
      tracker.recordRound('q1');
    }
    assert.equal(tracker.roundsSoFar('q1'), DEFAULT_MAX_CHALLENGE_ROUNDS);
    assert.equal(tracker.shouldChallenge('q1'), false);
  });

  test('recordRound on one key does not affect a different, unrelated key', () => {
    const tracker = new ChallengeTracker();
    tracker.recordRound('q1');
    tracker.recordRound('q1');
    assert.equal(tracker.shouldChallenge('q1'), false);
    assert.equal(tracker.shouldChallenge('q2'), true);
    assert.equal(tracker.roundsSoFar('q2'), 0);
  });

  test('a custom maxRounds is honored instead of the default', () => {
    const tracker = new ChallengeTracker(1);
    assert.equal(tracker.shouldChallenge('q1'), true);
    tracker.recordRound('q1');
    assert.equal(tracker.roundsSoFar('q1'), 1);
    assert.equal(tracker.shouldChallenge('q1'), false);
  });

  test('recordRound increments the counter on each call', () => {
    const tracker = new ChallengeTracker(5);
    tracker.recordRound('q1');
    tracker.recordRound('q1');
    tracker.recordRound('q1');
    assert.equal(tracker.roundsSoFar('q1'), 3);
  });
  ```

- [ ] **Step 2: Run the test and confirm it fails**

  Run from the repo root (`/home/leonardo/projects/skills`):

  ```bash
  node --test plugins/synapse/tests/challenger-loop.test.ts
  ```

  Expected: FAIL before `challenger-loop.ts` exists. Node throws
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '.../plugins/synapse/scripts/lib/challenger-loop.ts' imported from
  '.../plugins/synapse/tests/challenger-loop.test.ts'` and the summary
  reports `tests 1`, `pass 0`, `fail 1` (the whole file fails to load
  as a single failing test, since `challenger-loop.ts` does not exist
  yet). This was verified for real against this exact test file before
  this task was written.

- [ ] **Step 3: Create `plugins/synapse/scripts/lib/challenger-loop.ts`**

  Write this exact content:

  ```ts
  export const DEFAULT_MAX_CHALLENGE_ROUNDS = 2;

  export class ChallengeTracker {
    private readonly maxRounds: number;
    private readonly rounds: Map<string, number>;

    constructor(maxRounds: number = DEFAULT_MAX_CHALLENGE_ROUNDS) {
      this.maxRounds = maxRounds;
      this.rounds = new Map();
    }

    shouldChallenge(questionKey: string): boolean {
      return this.roundsSoFar(questionKey) < this.maxRounds;
    }

    recordRound(questionKey: string): void {
      this.rounds.set(questionKey, this.roundsSoFar(questionKey) + 1);
    }

    roundsSoFar(questionKey: string): number {
      return this.rounds.get(questionKey) ?? 0;
    }
  }
  ```

- [ ] **Step 4: Run the tests again and confirm they pass, with the coverage gate**

  Run from the repo root:

  ```bash
  node --test --experimental-test-coverage \
    --test-coverage-include='plugins/synapse/scripts/lib/**' \
    --test-coverage-lines=95 --test-coverage-functions=95 \
    plugins/synapse/tests/challenger-loop.test.ts
  ```

  Expected: PASS — all 7 tests, 0 failures (`tests 7`, `pass 7`,
  `fail 0`), and the coverage report shows
  `plugins/synapse/scripts/lib/challenger-loop.ts` at 100.00% lines,
  100.00% branches, 100.00% functions. This exact command and this
  exact 100.00/100.00/100.00 result were verified for real against
  this task's own test and implementation content before this task was
  written.

  Do not rely on the repo-root `npm run test` script for this
  verification — it already runs every plugin's test suite
  (`plugins/*/tests/*.test.ts`), so a failure there would not tell you
  whether this task's two `.ts` files are correct in isolation. The
  scoped command above is the one this step's "Expected" result was
  measured against.

- [ ] **Step 5: Write the challenger prompt template**

  Create `plugins/synapse/skills/brainstorm/references/challenger-prompt.md`
  with exactly this content:

  ```markdown
  # Challenger Subagent Prompt Template

  Fill every `{{...}}` slot; send the result as the subagent's prompt.

  ---

  You are the challenger. You are a skeptical stand-in for a human who
  was NOT part of picking the recommended answer below — your job is
  to find the best answer to the question below, not to be agreeable.

  ## Question

  `newton:brainstorm` asked:

  {{question}}

  ## Recommended answer

  {{recommended_answer}}

  You are shown only the answer as it was stated, never the reasoning
  trail that produced it, so that you cannot rubber-stamp reasoning
  you already agree with.

  ## Seed idea

  The only other source of truth you may draw on — the original
  GitHub issue this plan is built from, verbatim (title, then body,
  then each comment):

  {{seed_idea}}

  ## Your reply

  Reply in exactly one of these two shapes, and nothing else:

  ACCEPT: <one-sentence reason the recommended answer stands>
  COUNTER: <a different answer, with reasoning, grounded only in the
  seed idea above and the question itself>

  Never reply in a third shape, and never ask a question back — a
  challenger that asks its own question stalls the loop, so you must
  resolve to accept or counter within this single turn.
  ```

  This file gets no test and no TDD step: it is prose consumed by an
  LLM agent, not code consumed by a compiler or test runner, so it
  isn't unit-testable — the same treatment task 006 gave `SKILL.md`.

- [ ] **Step 6: Hand off files for staging**

  This task's executor does not run git commands. Once Steps 1-5 are
  complete and Step 4's scoped `node --test` run passes with lines and
  functions coverage both ≥ 95% for `plugins/synapse/scripts/lib/**`,
  the orchestrator stages exactly the files listed in this task's
  frontmatter:

  - `plugins/synapse/skills/brainstorm/references/challenger-prompt.md`
  - `plugins/synapse/scripts/lib/challenger-loop.ts`
  - `plugins/synapse/tests/challenger-loop.test.ts`
