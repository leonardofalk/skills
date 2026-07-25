import { loadConfig } from './lib/config.ts';
import { openStore } from './lib/store.ts';
import { reindex } from './lib/indexer.ts';
import { knowledgeDbPath } from './lib/paths.ts';

export function runReindexCli(projectRoot: string): number {
  try {
    const config = loadConfig(projectRoot);
    const store = openStore(knowledgeDbPath(projectRoot));
    const summary = reindex(store, projectRoot, config.knowledge);
    store.close();
    console.log(JSON.stringify(summary, null, 2));
    if (summary.skipped.length > 0) {
      console.error(`${summary.skipped.length} file(s)/directories skipped — see "skipped" above for reasons.`);
    }
    return 0;
  } catch (e) {
    console.error(`reindex failed: ${(e as Error).message}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = runReindexCli(process.argv[2] ?? process.cwd());
}
