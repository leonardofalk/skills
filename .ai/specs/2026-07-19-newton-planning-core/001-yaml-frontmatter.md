---
task: 1
slug: yaml-frontmatter
requires: []
status: pending
model: sonnet
effort: high
files:
  - plugins/newton/package.json
  - plugins/newton/scripts/lib/yaml-lite.ts
  - plugins/newton/scripts/lib/frontmatter.ts
  - plugins/newton/tests/yaml-lite.test.ts
  - plugins/newton/tests/frontmatter.test.ts
---

# Task One — YAML-lite parser and frontmatter module

Read `000-overview.md` first (architecture, global constraints).

**Why zero-dep:** plugins are copied on install with no `npm install`
step, so a YAML npm package would be missing at runtime on any machine
that installs Newton. We parse a strict YAML subset we also emit.

**Subset supported:** top-level mapping; nested mappings (exactly
2-space indent); block sequences of scalars or flat maps; flow arrays
`[a, b]`; scalars (unquoted/quoted strings, integers, floats,
booleans). Full-line `#` comments and blank lines ignored. Everything
else is a loud error with a line number. Values containing `", "` must
be quoted or use block arrays.

**Interfaces (produced — later tasks import these exact names):**

```ts
// yaml-lite.ts
export type YamlValue = string | number | boolean | YamlValue[] | YamlMap;
export interface YamlMap { [key: string]: YamlValue }
export class YamlLiteError extends Error { readonly line: number }
export function parseYamlLite(src: string): YamlMap;

// frontmatter.ts
export interface FrontmatterDoc { data: YamlMap; body: string; yamlText: string }
export class FrontmatterError extends Error {}
export function extractFrontmatter(markdown: string): FrontmatterDoc;
export function updateFrontmatterField(markdown: string, key: string, value: string): string;
```

- [ ] **Step 1: Pin ESM for the plugin**

Create `plugins/newton/package.json`:

```json
{
  "name": "newton-plugin-scripts",
  "private": true,
  "type": "module"
}
```

- [ ] **Step 2: Write the failing tests**

Create `plugins/newton/tests/yaml-lite.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYamlLite, YamlLiteError } from '../scripts/lib/yaml-lite.ts';

test('parses scalar types', () => {
  const out = parseYamlLite('name: newton\ncount: 3\nratio: 0.5\nneg: -2\nflag: true\noff: false\n');
  assert.deepEqual(out, { name: 'newton', count: 3, ratio: 0.5, neg: -2, flag: true, off: false });
});

test('parses quoted strings and colon-bearing values', () => {
  const out = parseYamlLite('a: "hello world"\nb: \'x\'\nuses: skill:my-verify\n');
  assert.deepEqual(out, { a: 'hello world', b: 'x', uses: 'skill:my-verify' });
});

test('parses flow arrays including empty', () => {
  const out = parseYamlLite('requires: [1, 2]\nskills: [a, b-c]\nnone: []\n');
  assert.deepEqual(out, { requires: [1, 2], skills: ['a', 'b-c'], none: [] });
});

test('parses nested mappings at 2-space indent', () => {
  const out = parseYamlLite('plan:\n  task_size:\n    warn_kb: 16\n    fail_kb: 32\n  rewrite_attempts: 2\n');
  assert.deepEqual(out, { plan: { task_size: { warn_kb: 16, fail_kb: 32 }, rewrite_attempts: 2 } });
});

test('parses block sequences of scalars', () => {
  const out = parseYamlLite('files:\n  - a/b.ts\n  - c.md\n');
  assert.deepEqual(out, { files: ['a/b.ts', 'c.md'] });
});

test('parses block sequences of flat maps (hook entries)', () => {
  const src = 'before_write:\n  - uses: skill:x\n    continue_on_error: false\n  - uses: script:y.ts\n';
  assert.deepEqual(parseYamlLite(src), {
    before_write: [
      { uses: 'skill:x', continue_on_error: false },
      { uses: 'script:y.ts' },
    ],
  });
});

test('ignores comments and blank lines', () => {
  assert.deepEqual(parseYamlLite('# top\n\na: 1\n# mid\nb: 2\n'), { a: 1, b: 2 });
});

test('empty input yields empty map', () => {
  assert.deepEqual(parseYamlLite(''), {});
});

const bad: Array<[string, string, RegExp]> = [
  ['tab', 'a:\tx\n', /tabs/],
  ['odd indent', 'a:\n   b: 1\n', /multiple of 2/],
  ['duplicate key', 'a: 1\na: 2\n', /duplicate key "a"/],
  ['no space after colon', 'a:1\n', /expected "key: value"/],
  ['unterminated flow array', 'a: [1, 2\n', /unterminated/],
  ['key without value', 'a:\nb: 1\n', /has no value/],
  ['sequence at top level', '- a\n', /top level must be a mapping/],
  ['stray deep indent', 'a: 1\n    b: 2\n', /unexpected indentation|unparsed/],
  ['nested block in sequence item', 'h:\n  - uses: x\n    deep:\n      k: 1\n', /not supported|has no value/],
];
for (const [name, src, re] of bad) {
  test(`rejects ${name}`, () => {
    assert.throws(() => parseYamlLite(src), (e: unknown) => e instanceof YamlLiteError && re.test((e as Error).message));
  });
}

test('errors carry 1-based line numbers', () => {
  try {
    parseYamlLite('ok: 1\nbroken\n');
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e instanceof YamlLiteError);
    assert.equal(e.line, 2);
  }
});
```

Create `plugins/newton/tests/frontmatter.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFrontmatter, updateFrontmatterField, FrontmatterError } from '../scripts/lib/frontmatter.ts';

const DOC = '---\ntask: 3\nslug: build-x\nstatus: pending\n---\n\n# Body\n\ntext\n';

test('extracts data, yamlText and body', () => {
  const doc = extractFrontmatter(DOC);
  assert.deepEqual(doc.data, { task: 3, slug: 'build-x', status: 'pending' });
  assert.equal(doc.yamlText, 'task: 3\nslug: build-x\nstatus: pending\n');
  assert.equal(doc.body, '\n# Body\n\ntext\n');
});

test('rejects documents without a leading fence', () => {
  assert.throws(() => extractFrontmatter('# no fence\n'), FrontmatterError);
});

test('rejects unterminated frontmatter', () => {
  assert.throws(() => extractFrontmatter('---\na: 1\n'), FrontmatterError);
});

test('updateFrontmatterField replaces exactly one scalar line, body untouched', () => {
  const next = updateFrontmatterField(DOC, 'status', 'in_progress');
  assert.equal(next, '---\ntask: 3\nslug: build-x\nstatus: in_progress\n---\n\n# Body\n\ntext\n');
  assert.equal(extractFrontmatter(DOC).data.status, 'pending'); // input not mutated
});

test('updateFrontmatterField rejects unknown keys', () => {
  assert.throws(() => updateFrontmatterField(DOC, 'nope', 'x'), /no top-level key "nope"/);
});

test('updateFrontmatterField rejects non-scalar keys', () => {
  const doc = '---\nhooks:\n  plan:\n    before_write: []\nstatus: pending\n---\nB\n';
  assert.throws(() => updateFrontmatterField(doc, 'hooks', 'x'), /not a scalar/);
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `node --test plugins/newton/tests/yaml-lite.test.ts plugins/newton/tests/frontmatter.test.ts`
Expected: FAIL — `ERR_MODULE_NOT_FOUND` (modules do not exist yet).

- [ ] **Step 4: Implement `plugins/newton/scripts/lib/yaml-lite.ts`**

```ts
export type YamlValue = string | number | boolean | YamlValue[] | YamlMap;
export interface YamlMap { [key: string]: YamlValue }

export class YamlLiteError extends Error {
  readonly line: number;
  constructor(message: string, line: number) {
    super(`line ${line}: ${message}`);
    this.name = 'YamlLiteError';
    this.line = line;
  }
}

interface Line { indent: number; text: string; nr: number }
interface Cursor { i: number }

function toLines(src: string): Line[] {
  const out: Line[] = [];
  const rows = src.split('\n');
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    if (raw.includes('\t')) throw new YamlLiteError('tabs are not allowed', i + 1);
    const text = raw.trim();
    if (text === '' || text.startsWith('#')) continue;
    const indent = raw.length - raw.trimStart().length;
    if (indent % 2 !== 0) throw new YamlLiteError('indentation must be a multiple of 2 spaces', i + 1);
    out.push({ indent, text, nr: i + 1 });
  }
  return out;
}

function parseScalar(text: string, nr: number): YamlValue {
  if (text.startsWith('[')) {
    if (!text.endsWith(']')) throw new YamlLiteError('unterminated flow array', nr);
    const inner = text.slice(1, -1).trim();
    if (inner === '') return [];
    return inner.split(',').map((part) => parseScalar(part.trim(), nr));
  }
  const quoted =
    (text.startsWith('"') && text.endsWith('"') && text.length >= 2) ||
    (text.startsWith("'") && text.endsWith("'") && text.length >= 2);
  if (quoted) return text.slice(1, -1);
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  return text;
}

function splitKey(text: string, nr: number): { key: string; rest: string } {
  const m = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(text);
  if (m === null) throw new YamlLiteError(`expected "key: value", got "${text}"`, nr);
  return { key: m[1], rest: (m[2] ?? '').trim() };
}

function parseBlock(lines: Line[], pos: Cursor, indent: number): YamlValue {
  return lines[pos.i].text.startsWith('- ')
    ? parseSequence(lines, pos, indent)
    : parseMap(lines, pos, indent);
}

function parseMap(lines: Line[], pos: Cursor, indent: number): YamlMap {
  const map: YamlMap = {};
  while (pos.i < lines.length) {
    const line = lines[pos.i];
    if (line.indent < indent) break;
    if (line.indent > indent) throw new YamlLiteError('unexpected indentation', line.nr);
    if (line.text.startsWith('- ')) break;
    const { key, rest } = splitKey(line.text, line.nr);
    if (key in map) throw new YamlLiteError(`duplicate key "${key}"`, line.nr);
    pos.i += 1;
    if (rest !== '') {
      map[key] = parseScalar(rest, line.nr);
      continue;
    }
    const next = lines[pos.i];
    if (next === undefined || next.indent <= indent) {
      throw new YamlLiteError(`key "${key}" has no value (use [] or an indented block)`, line.nr);
    }
    if (next.indent !== indent + 2) {
      throw new YamlLiteError('nested blocks must be indented exactly 2 spaces', next.nr);
    }
    map[key] = parseBlock(lines, pos, indent + 2);
  }
  return map;
}

function parseSequenceItemMap(lines: Line[], pos: Cursor, indent: number, first: Line, itemText: string): YamlMap {
  const { key, rest } = splitKey(itemText, first.nr);
  if (rest === '') throw new YamlLiteError('nested blocks inside sequence items are not supported', first.nr);
  const item: YamlMap = { [key]: parseScalar(rest, first.nr) };
  while (pos.i < lines.length && lines[pos.i].indent === indent + 2 && !lines[pos.i].text.startsWith('- ')) {
    const cont = lines[pos.i];
    const kv = splitKey(cont.text, cont.nr);
    if (kv.rest === '') throw new YamlLiteError('nested blocks inside sequence items are not supported', cont.nr);
    if (kv.key in item) throw new YamlLiteError(`duplicate key "${kv.key}"`, cont.nr);
    item[kv.key] = parseScalar(kv.rest, cont.nr);
    pos.i += 1;
  }
  return item;
}

function parseSequence(lines: Line[], pos: Cursor, indent: number): YamlValue[] {
  const arr: YamlValue[] = [];
  while (pos.i < lines.length) {
    const line = lines[pos.i];
    if (line.indent !== indent || !line.text.startsWith('- ')) break;
    const itemText = line.text.slice(2).trim();
    pos.i += 1;
    if (/^[A-Za-z_][\w-]*:(\s|$)/.test(itemText)) {
      arr.push(parseSequenceItemMap(lines, pos, indent, line, itemText));
    } else {
      arr.push(parseScalar(itemText, line.nr));
    }
  }
  return arr;
}

export function parseYamlLite(src: string): YamlMap {
  const lines = toLines(src);
  if (lines.length === 0) return {};
  if (lines[0].indent !== 0) throw new YamlLiteError('top level must not be indented', lines[0].nr);
  if (lines[0].text.startsWith('- ')) throw new YamlLiteError('top level must be a mapping', lines[0].nr);
  const pos: Cursor = { i: 0 };
  const map = parseMap(lines, pos, 0);
  if (pos.i < lines.length) throw new YamlLiteError('unparsed trailing content', lines[pos.i].nr);
  return map;
}
```

- [ ] **Step 5: Implement `plugins/newton/scripts/lib/frontmatter.ts`**

```ts
import { parseYamlLite, type YamlMap } from './yaml-lite.ts';

export interface FrontmatterDoc { data: YamlMap; body: string; yamlText: string }

export class FrontmatterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FrontmatterError';
  }
}

const FENCE = '---\n';

export function extractFrontmatter(markdown: string): FrontmatterDoc {
  if (!markdown.startsWith(FENCE)) {
    throw new FrontmatterError('document must start with a "---" frontmatter fence');
  }
  const close = markdown.indexOf('\n---\n', FENCE.length - 1);
  if (close === -1) {
    throw new FrontmatterError('unterminated frontmatter: missing closing "---" fence');
  }
  const yamlText = markdown.slice(FENCE.length, close + 1);
  const body = markdown.slice(close + '\n---\n'.length);
  return { data: parseYamlLite(yamlText), body, yamlText };
}

export function updateFrontmatterField(markdown: string, key: string, value: string): string {
  const doc = extractFrontmatter(markdown);
  if (!(key in doc.data)) {
    throw new FrontmatterError(`frontmatter has no top-level key "${key}"`);
  }
  const lines = doc.yamlText.split('\n');
  const idx = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (idx === -1 || !/^[\w-]+:\s+\S/.test(lines[idx])) {
    throw new FrontmatterError(`key "${key}" is not a scalar frontmatter field`);
  }
  const updated = [...lines.slice(0, idx), `${key}: ${value}`, ...lines.slice(idx + 1)];
  return `${FENCE}${updated.join('\n')}---\n${doc.body}`;
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `node --test plugins/newton/tests/yaml-lite.test.ts plugins/newton/tests/frontmatter.test.ts`
Expected: PASS — all tests, 0 failures.

- [ ] **Step 7: Commit**

```bash
git add plugins/newton/package.json plugins/newton/scripts/lib/yaml-lite.ts plugins/newton/scripts/lib/frontmatter.ts plugins/newton/tests/
git commit -m "$(cat <<'EOF'
feat: add zero-dep yaml-lite parser and frontmatter module

Strict YAML subset (loud line-numbered errors) plus frontmatter
extract/targeted-update for Newton plan files.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```
