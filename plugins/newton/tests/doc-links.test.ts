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
