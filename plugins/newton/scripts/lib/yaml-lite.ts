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
