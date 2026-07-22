---
task: 1
slug: doc-links-script
requires: []
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/scripts/lib/doc-links.ts
  - plugins/newton/scripts/check-doc-links.ts
  - plugins/newton/tests/doc-links.test.ts
---

# Task First — Doc Links Checker Script

Read `000-overview.md` first.

## Interfaces

Produced for tasks 2-6, which all edit `README.md` and are gated by
the `work.after_task` hook `script:plugins/newton/scripts/check-doc-links.ts`
declared in `000-overview.md`. Tasks 2-6 do not import anything from
this task directly — they are gated by the CLI's exit code only.

```ts
// plugins/newton/scripts/lib/doc-links.ts
export interface DocLinkFinding { file: string; link: string; message: string }
export function checkDocLinks(filePath: string, root: string): DocLinkFinding[];
// Reads `filePath` (resolved against `root`) and returns one finding per
// markdown link `[text](path)` or `@relative/path` reference whose target
// does not exist on disk, relative to filePath's own directory. Skips
// `http://`, `https://`, `mailto:` links and `#anchor`-only links. The
// same broken link text is reported once even if it appears more than once.

// plugins/newton/scripts/check-doc-links.ts
// CLI: node check-doc-links.ts [file] [--root <project-root>]
// file defaults to "README.md", --root defaults to process.cwd().
export function main(argv: string[]): number; // 0 clean, 1 broken reference(s) found, 2 usage error
```

- [ ] **Step 1: Write the failing test suite**

Create `plugins/newton/tests/doc-links.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkDocLinks } from '../scripts/lib/doc-links.ts';

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), 'newton-doc-links-'));
}

test('markdown link to an existing relative file passes', () => {
  const root = tempRoot();
  writeFileSync(join(root, 'target.md'), '# Target\n');
  writeFileSync(join(root, 'README.md'), 'See [the target](target.md) for details.\n');
  assert.deepEqual(checkDocLinks('README.md', root), []);
});

test('markdown link to a missing relative file is flagged', () => {
  const root = tempRoot();
  writeFileSync(join(root, 'README.md'), 'See [the target](missing.md) for details.\n');
  const findings = checkDocLinks('README.md', root);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].link, 'missing.md');
  assert.match(findings[0].message, /broken reference "missing\.md"/);
});

test('external http(s) and mailto links are skipped', () => {
  const root = tempRoot();
  writeFileSync(
    join(root, 'README.md'),
    '[a](https://example.com/x) [b](http://example.com) [c](mailto:me@example.com)\n',
  );
  assert.deepEqual(checkDocLinks('README.md', root), []);
});

test('in-page anchor-only links are skipped', () => {
  const root = tempRoot();
  writeFileSync(join(root, 'README.md'), 'Jump to [Setup](#setup) below.\n');
  assert.deepEqual(checkDocLinks('README.md', root), []);
});

test('a link with a trailing anchor resolves the file part only', () => {
  const root = tempRoot();
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(root, 'docs', 'guide.md'), '# Guide\n');
  writeFileSync(join(root, 'README.md'), 'See [Guide](docs/guide.md#install).\n');
  assert.deepEqual(checkDocLinks('README.md', root), []);
});

test('@-style reference to an existing file passes', () => {
  const root = tempRoot();
  writeFileSync(join(root, 'AGENTS.md'), '# Agents\n');
  writeFileSync(join(root, 'README.md'), 'Root instructions live in @AGENTS.md here.\n');
  assert.deepEqual(checkDocLinks('README.md', root), []);
});

test('@-style reference to a missing file is flagged', () => {
  const root = tempRoot();
  writeFileSync(join(root, 'README.md'), 'Root instructions live in @MISSING.md here.\n');
  const findings = checkDocLinks('README.md', root);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].link, 'MISSING.md');
  assert.match(findings[0].message, /broken reference "MISSING\.md"/);
});

test('the same broken reference repeated in the file is reported once', () => {
  const root = tempRoot();
  writeFileSync(join(root, 'README.md'), '[first](missing.md) and again [second](missing.md)\n');
  assert.equal(checkDocLinks('README.md', root).length, 1);
});

const CLI = new URL('../scripts/check-doc-links.ts', import.meta.url).pathname;

test('CLI exits 0 with OK when every reference resolves', () => {
  const root = tempRoot();
  writeFileSync(join(root, 'README.md'), 'No links here.\n');
  const out = execFileSync(process.execPath, [CLI, '--root', root], { encoding: 'utf8' });
  assert.match(out, /doc links: OK/);
});

test('CLI exits 1 and prints the broken reference when README has one', () => {
  const root = tempRoot();
  writeFileSync(join(root, 'README.md'), 'See [gone](gone.md).\n');
  try {
    execFileSync(process.execPath, [CLI, '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /broken reference "gone\.md"/);
  }
});

test('CLI checks an explicit file argument instead of README.md', () => {
  const root = tempRoot();
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(root, 'docs', 'guide.md'), 'See [gone](gone.md).\n');
  try {
    execFileSync(process.execPath, [CLI, 'docs/guide.md', '--root', root], { encoding: 'utf8', stdio: 'pipe' });
    assert.fail('should have exited 1');
  } catch (e) {
    const err = e as { status: number; stdout: string };
    assert.equal(err.status, 1);
    assert.match(err.stdout, /docs\/guide\.md/);
  }
});

test('CLI exits 2 on usage errors (too many positional arguments)', () => {
  assert.throws(
    () => execFileSync(process.execPath, [CLI, 'a.md', 'b.md'], { encoding: 'utf8', stdio: 'pipe' }),
    (e: unknown) => (e as { status: number }).status === 2,
  );
});
```

- [ ] **Step 2: Run the suite and confirm it fails on the missing module**

Run: `node --test plugins/newton/tests/doc-links.test.ts`

Expected (RED):

```
node:internal/modules/esm/resolve:...
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../plugins/newton/scripts/lib/doc-links.ts' imported from '.../plugins/newton/tests/doc-links.test.ts'
```

- [ ] **Step 3: Implement `plugins/newton/scripts/lib/doc-links.ts`**

```ts
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export interface DocLinkFinding {
  file: string;
  link: string;
  message: string;
}

const MARKDOWN_LINK = /\[[^\]]*\]\(([^)]+)\)/g;
const AT_REFERENCE = /(^|\s)@([\w.][\w./-]*)/g;
const EXTERNAL_PREFIXES = ['http://', 'https://', 'mailto:'];

function isExternal(link: string): boolean {
  return EXTERNAL_PREFIXES.some((prefix) => link.startsWith(prefix));
}

function targetOf(link: string): string {
  const hashIndex = link.indexOf('#');
  return hashIndex === -1 ? link : link.slice(0, hashIndex);
}

export function checkDocLinks(filePath: string, root: string): DocLinkFinding[] {
  const absoluteFile = resolve(root, filePath);
  const content = readFileSync(absoluteFile, 'utf8');
  const fileDir = dirname(absoluteFile);
  const findings: DocLinkFinding[] = [];
  const seen = new Set<string>();

  const check = (link: string): void => {
    if (link.startsWith('#') || isExternal(link) || seen.has(link)) return;
    seen.add(link);
    const target = targetOf(link);
    if (!existsSync(join(fileDir, target))) {
      findings.push({
        file: filePath,
        link,
        message: `broken reference "${link}" — no file at ${join(fileDir, target)}`,
      });
    }
  };

  for (const match of content.matchAll(MARKDOWN_LINK)) check(match[1].trim());
  for (const match of content.matchAll(AT_REFERENCE)) check(match[2]);

  return findings;
}
```

- [ ] **Step 4: Run again and confirm only the CLI tests fail**

Run: `node --test plugins/newton/tests/doc-links.test.ts`

Expected: the 8 library tests pass; the 4 CLI tests fail because
`check-doc-links.ts` does not exist yet, e.g.:

```
Error: Cannot find module '.../plugins/newton/scripts/check-doc-links.ts'
```

- [ ] **Step 5: Implement `plugins/newton/scripts/check-doc-links.ts`**

```ts
import { checkDocLinks } from './lib/doc-links.ts';

const USAGE = 'usage: check-doc-links.ts [file] [--root <project-root>]\n';

export function main(argv: string[]): number {
  let root = process.cwd();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') {
      const value = argv[i + 1];
      if (value === undefined) {
        process.stderr.write(USAGE);
        return 2;
      }
      root = value;
      i += 1;
    } else {
      positional.push(argv[i]);
    }
  }
  const [file, ...extra] = positional;
  if (extra.length > 0) {
    process.stderr.write(USAGE);
    return 2;
  }
  const target = file ?? 'README.md';
  const findings = checkDocLinks(target, root);
  for (const f of findings) process.stdout.write(`error: ${f.file}: ${f.message}\n`);
  if (findings.length > 0) {
    process.stderr.write(`doc links: ${findings.length} broken reference(s)\n`);
    return 1;
  }
  process.stdout.write('doc links: OK\n');
  return 0;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
```

- [ ] **Step 6: Run the full suite and confirm it passes**

Run: `node --test plugins/newton/tests/doc-links.test.ts`
Expected (GREEN): `# pass 12` and `# fail 0`.

Then run the whole repo suite with coverage:
`make test`
Expected: all suites pass and
`plugins/newton/scripts/lib/doc-links.ts` reports 100% line/function
coverage (every branch in `checkDocLinks`, `isExternal`, and
`targetOf` is exercised by the 8 library tests above), comfortably
above the 95% gate.

- [ ] **Step 7: Commit**

```bash
git add plugins/newton/scripts/lib/doc-links.ts plugins/newton/scripts/check-doc-links.ts plugins/newton/tests/doc-links.test.ts
git commit -m "$(cat <<'EOF'
feat: add doc links checker script for README verification

Adds checkDocLinks (markdown-link and @-reference existence check)
and its CLI, wired as the work.after_task gate for the documentation
improvement plan's remaining README-editing tasks.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```
