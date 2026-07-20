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
