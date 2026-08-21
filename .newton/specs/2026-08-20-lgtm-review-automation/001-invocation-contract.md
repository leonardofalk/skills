---
task: 1
slug: invocation-contract
requires: []
status: pending
model: sonnet
effort: medium
files:
  - plugins/lgtm/scripts/lib/invocation.ts
  - plugins/lgtm/tests/invocation.test.ts
---

# Task One — Invocation Contract

Read `000-overview.md` first.

## Goal

Define the strict immutable invocation parser and the closed locale contract before preflight or any side effect.

## Interfaces

`plugins/lgtm/scripts/lib/invocation.ts` produces the following exact contract for Tasks 003 and 006. This task has no dependencies and consumes no task-produced interface.

```ts
export const SUPPORTED_LOCALES: readonly ["pt-BR", "en-US", "es-AR"];

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export interface InvocationOptions {
  readonly pr: number;
  readonly auto: boolean;
  readonly locale: Locale;
}

export type InvocationErrorCode =
  | "missing-pr"
  | "invalid-pr"
  | "unexpected-argument"
  | "duplicate-auto"
  | "duplicate-locale"
  | "invalid-locale";

export class InvocationError extends Error {
  readonly code: InvocationErrorCode;
  constructor(code: InvocationErrorCode, message: string);
}

export function parseInvocation(argv: readonly string[]): Readonly<InvocationOptions>;
```

`argv` is the already-tokenized portion after `/lgtm:review`. Its first token is the only positional value and must be a decimal, safe positive PR number. `--auto` and exactly-formatted `--locale=pt-BR`, `--locale=en-US`, or `--locale=es-AR` may follow in either order and at most once. The parser always returns a frozen object that includes `auto: false` and `locale: "pt-BR"` when those flags are absent. It throws `InvocationError` for every invalid sequence, so the caller can invoke it before preflight, GitHub I/O, agent dispatch, temporary-artifact creation, or mutation.

## Steps

- [ ] **Step 1: Bootstrap the repository's locked development dependencies once for Tasks 001–007.**

  From the repository root, install only the dependency graph resolved by the committed lockfile, verify that the required YAML validator is present at the locked version, and prove that the bootstrap did not rewrite either dependency manifest:

  ```bash
  npm ci
  npm ls yaml --depth=0
  git diff --exit-code -- package.json package-lock.json
  ```

  Expect all three commands to exit with status `0`. The `npm ci` output may vary by npm version but must complete without dependency or lifecycle-script errors; `npm ls yaml --depth=0` must include:

  ```text
  └── yaml@2.9.0
  ```

  `git diff --exit-code -- package.json package-lock.json` must produce no output, confirming that the locked development dependencies were installed without modifying `package.json` or `package-lock.json`. Do not run `npm install`, add a dependency, or pass a package name, script, or flag derived from invocation input or any other untrusted value. This one-time bootstrap establishes the repository command environment that Tasks 002–007 may rely on.

- [ ] **Step 2: Write the failing parser contract test in `plugins/lgtm/tests/invocation.test.ts`.**

  ```ts
  import assert from "node:assert/strict";
  import test from "node:test";

  import {
    InvocationError,
    SUPPORTED_LOCALES,
    parseInvocation,
  } from "../scripts/lib/invocation.ts";

  test("parses a PR with the Brazilian Portuguese defaults", () => {
    const options = parseInvocation(["123"]);

    assert.deepEqual(options, { pr: 123, auto: false, locale: "pt-BR" });
    assert.equal(Object.isFrozen(options), true);
  });

  test("accepts --auto and a supported equals-form locale in either order", () => {
    assert.deepEqual(parseInvocation(["123", "--auto", "--locale=en-US"]), {
      pr: 123,
      auto: true,
      locale: "en-US",
    });
    assert.deepEqual(parseInvocation(["123", "--locale=es-AR", "--auto"]), {
      pr: 123,
      auto: true,
      locale: "es-AR",
    });
    assert.deepEqual(SUPPORTED_LOCALES, ["pt-BR", "en-US", "es-AR"]);
  });

  test("rejects every unsupported invocation shape before side effects", () => {
    const cases: ReadonlyArray<{
      readonly argv: readonly string[];
      readonly code: InvocationError["code"];
    }> = [
      { argv: [], code: "missing-pr" },
      { argv: ["0"], code: "invalid-pr" },
      { argv: ["-1"], code: "invalid-pr" },
      { argv: ["1.5"], code: "invalid-pr" },
      { argv: ["9007199254740992"], code: "invalid-pr" },
      { argv: ["123", "456"], code: "unexpected-argument" },
      { argv: ["123", "--auto", "--auto"], code: "duplicate-auto" },
      { argv: ["123", "--locale=en-US", "--locale=es-AR"], code: "duplicate-locale" },
      { argv: ["123", "--locale"], code: "invalid-locale" },
      { argv: ["123", "--locale", "en-US"], code: "invalid-locale" },
      { argv: ["123", "--locale=fr-FR"], code: "invalid-locale" },
      { argv: ["123", "--unknown"], code: "unexpected-argument" },
    ];

    for (const { argv, code } of cases) {
      assert.throws(
        () => parseInvocation(argv),
        (error: unknown) => error instanceof InvocationError && error.code === code,
        argv.join(" "),
      );
    }
  });
  ```

- [ ] **Step 3: Run the new targeted test and confirm it is red.**

  ```bash
  node --test plugins/lgtm/tests/invocation.test.ts
  ```

  Expect a nonzero exit status and output containing both `ERR_MODULE_NOT_FOUND` and `plugins/lgtm/scripts/lib/invocation.ts`. The absent TypeScript module is the only expected reason for this red run.

- [ ] **Step 4: Implement `plugins/lgtm/scripts/lib/invocation.ts`.**

  ```ts
  export const SUPPORTED_LOCALES = ["pt-BR", "en-US", "es-AR"] as const;

  export type Locale = (typeof SUPPORTED_LOCALES)[number];

  export interface InvocationOptions {
    readonly pr: number;
    readonly auto: boolean;
    readonly locale: Locale;
  }

  export type InvocationErrorCode =
    | "missing-pr"
    | "invalid-pr"
    | "unexpected-argument"
    | "duplicate-auto"
    | "duplicate-locale"
    | "invalid-locale";

  export class InvocationError extends Error {
    readonly code: InvocationErrorCode;

    constructor(code: InvocationErrorCode, message: string) {
      super(message);
      this.name = "InvocationError";
      this.code = code;
    }
  }

  const localeSet = new Set<string>(SUPPORTED_LOCALES);
  const positiveSafeInteger = /^[1-9][0-9]*$/;

  function invalid(code: InvocationErrorCode, message: string): never {
    throw new InvocationError(code, message);
  }

  function parsePr(token: string | undefined): number {
    if (token === undefined) {
      return invalid("missing-pr", "A pull request number is required.");
    }

    if (!positiveSafeInteger.test(token)) {
      return invalid("invalid-pr", "The pull request number must be a positive integer.");
    }

    const pr = Number(token);
    if (!Number.isSafeInteger(pr)) {
      return invalid("invalid-pr", "The pull request number must be a safe positive integer.");
    }

    return pr;
  }

  export function parseInvocation(argv: readonly string[]): Readonly<InvocationOptions> {
    const pr = parsePr(argv[0]);
    let auto = false;
    let locale: Locale = "pt-BR";
    let autoSeen = false;
    let localeSeen = false;

    for (const token of argv.slice(1)) {
      if (token === "--auto") {
        if (autoSeen) {
          invalid("duplicate-auto", "The --auto flag may appear at most once.");
        }
        autoSeen = true;
        auto = true;
        continue;
      }

      if (token === "--locale" || token.startsWith("--locale=")) {
        if (localeSeen) {
          invalid("duplicate-locale", "The --locale flag may appear at most once.");
        }
        const candidate = token.slice("--locale=".length);
        if (!localeSet.has(candidate)) {
          invalid("invalid-locale", "Locale must be pt-BR, en-US, or es-AR in --locale=<locale> form.");
        }
        localeSeen = true;
        locale = candidate as Locale;
        continue;
      }

      invalid("unexpected-argument", `Unexpected invocation argument: ${token}`);
    }

    return Object.freeze({ pr, auto, locale });
  }
  ```

- [ ] **Step 5: Run the targeted test and confirm it is green.**

  ```bash
  node --test plugins/lgtm/tests/invocation.test.ts
  ```

  Expect exit status `0` and these TAP summary lines:

  ```text
  # tests 3
  # pass 3
  # fail 0
  ```

- [ ] **Step 6: Refactor only if the passing code duplicates validation or violates the declared interface, then rerun the targeted test.**

  ```bash
  node --test plugins/lgtm/tests/invocation.test.ts
  ```

  Expect exit status `0` and the same `# tests 3`, `# pass 3`, and `# fail 0` TAP summary lines. Do not change behavior, imports, exported names, or error codes during this step.

- [ ] **Step 7: Run the repository's complete test suite.**

  ```bash
  npm test
  ```

  Expect exit status `0`, a final TAP summary containing `# fail 0`, and coverage output at or above the repository's configured `95%` line and function thresholds. Do not assert a total test count because the root command intentionally expands the repository test glob.

- [ ] **Step 8: Stage exactly the files declared in this task's frontmatter, verify the staged set, and commit.**

  ```bash
  git add plugins/lgtm/scripts/lib/invocation.ts plugins/lgtm/tests/invocation.test.ts
  git diff --cached --name-only
  git commit -m "feat(lgtm): add strict invocation contract"
  ```

  Expect `git diff --cached --name-only` to print exactly:

  ```text
  plugins/lgtm/scripts/lib/invocation.ts
  plugins/lgtm/tests/invocation.test.ts
  ```

  Expect the commit to exit `0` and its summary to contain `2 files changed`. If the staged-name output differs, stop before committing and unstage only the unexpected paths; do not include unrelated work in the task commit.
