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
