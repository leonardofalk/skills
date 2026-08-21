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
