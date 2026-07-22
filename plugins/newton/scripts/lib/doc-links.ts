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
