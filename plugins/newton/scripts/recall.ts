import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from './lib/config.ts';
import { openStore } from './lib/store.ts';
import { searchChunks, type SearchHit } from './lib/search.ts';
import { extractFrontmatter } from './lib/frontmatter.ts';
import { knowledgeDbPath } from './lib/paths.ts';

export const PHASE_POINTS = ['before_plan', 'before_work'] as const;
export type PhasePoint = (typeof PHASE_POINTS)[number];

export function extractQuerySeed(overviewBody: string): string {
  const goalMatch = overviewBody.match(/##\s*Goal\s*\n+([\s\S]*?)(?:\n##\s|\n*$)/i);
  const text = goalMatch ? goalMatch[1] : overviewBody.slice(0, 500);
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 4);
  return [...new Set(words)].slice(0, 12).join(' OR ');
}

export function formatRecall(phase: PhasePoint, hits: SearchHit[]): string {
  if (hits.length === 0) return '';
  const bullets = hits.map((h) => `- ${h.path}:${h.startLine}-${h.endLine} ${h.snippet}`);
  return [`newton: relevant knowledge context (${phase}) —`, ...bullets].join('\n');
}

export function runRecall(projectRoot: string, planDir: string, phase: PhasePoint): string {
  const config = loadConfig(projectRoot);
  if (config.knowledge.auto_recall === 'off') return '';
  const overviewPath = join(planDir, '000-overview.md');
  let raw: string;
  try {
    raw = readFileSync(overviewPath, 'utf8');
  } catch (e) {
    return `newton: recall skipped, cannot read ${overviewPath} (${(e as Error).message})`;
  }
  const query = extractQuerySeed(extractFrontmatter(raw).body);
  if (query.length === 0) return '';
  const store = openStore(knowledgeDbPath(projectRoot));
  try {
    return formatRecall(phase, searchChunks(store, query, config.knowledge.default_top_k));
  } finally {
    store.close();
  }
}

export function main(argv: string[]): number {
  const [planDir, phase, projectRootArg] = argv;
  if (planDir === undefined || phase === undefined) {
    console.error('usage: recall.ts <plan-dir> <before_plan|before_work> [project-root]');
    return 1;
  }
  if (!(PHASE_POINTS as readonly string[]).includes(phase)) {
    console.error(`recall.ts: unknown phase point "${phase}" — expected before_plan or before_work`);
    return 1;
  }
  try {
    const output = runRecall(projectRootArg ?? process.cwd(), planDir, phase as PhasePoint);
    if (output.length > 0) console.log(output);
    return 0;
  } catch (e) {
    console.error(`recall.ts: ${(e as Error).message}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
