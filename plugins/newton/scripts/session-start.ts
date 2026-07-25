import { loadConfig } from './lib/config.ts';
import { openStore } from './lib/store.ts';
import { reindex, type ReindexSummary } from './lib/indexer.ts';
import { knowledgeDbPath } from './lib/paths.ts';

export function formatDigest(summary: ReindexSummary): string {
  const lines = [
    `newton: reindexed ${summary.scanned} file(s) — ${summary.added} added, ` +
      `${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.removed} removed.`,
  ];
  for (const skip of summary.skipped) {
    lines.push(`newton: skipped ${skip.path} — ${skip.reason}`);
  }
  return lines.join('\n');
}

export function runSessionStart(projectRoot: string): string {
  try {
    const config = loadConfig(projectRoot);
    const store = openStore(knowledgeDbPath(projectRoot));
    try {
      return formatDigest(reindex(store, projectRoot, config.knowledge));
    } finally {
      store.close();
    }
  } catch (e) {
    return `newton: session-start reindex failed, index left as-is (${(e as Error).message})`;
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}
interface SessionStartPayload { cwd?: string }

export async function main(): Promise<number> {
  let projectRoot = process.cwd();
  try {
    const payload = JSON.parse(await readStdin()) as SessionStartPayload;
    if (typeof payload.cwd === 'string') projectRoot = payload.cwd;
  } catch {
    // no usable payload: fall back to process.cwd()
  }
  process.stdout.write(`${runSessionStart(projectRoot)}\n`);
  return 0;
}

if (import.meta.main) {
  main().then((code) => process.exit(code));
}
