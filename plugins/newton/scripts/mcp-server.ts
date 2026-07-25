import { createInterface } from 'node:readline';
import { knowledgeDbPath } from './lib/paths.ts';
import { loadConfig } from './lib/config.ts';
import { openStore, type Store } from './lib/store.ts';
import { createTools } from './lib/tools.ts';
import {
  createDispatcher, parseMessage, serializeMessage,
  JsonRpcParseError, ERROR_CODES, makeError,
} from './lib/mcp-protocol.ts';

const SERVER_INFO = { name: 'newton-knowledge', version: '0.1.0' };

export interface Server {
  handleLine(line: string): Promise<string | null>;
  close(): void;
  store: Store;
}

export function createServer(projectRoot: string): Server {
  const config = loadConfig(projectRoot);
  const store = openStore(knowledgeDbPath(projectRoot));
  const tools = createTools({ store, projectRoot, knowledge: config.knowledge });
  const dispatch = createDispatcher(tools, SERVER_INFO);

  async function handleLine(line: string): Promise<string | null> {
    const trimmed = line.trim();
    if (trimmed === '') return null;
    let req;
    try {
      req = parseMessage(trimmed);
    } catch (e) {
      const message = e instanceof JsonRpcParseError ? e.message : String(e);
      return serializeMessage(makeError(null, ERROR_CODES.PARSE_ERROR, message));
    }
    const res = await dispatch(req);
    return res === null ? null : serializeMessage(res);
  }

  return { handleLine, close: () => store.close(), store };
}

export function runServer(projectRoot: string): void {
  const server = createServer(projectRoot);
  const rl = createInterface({ input: process.stdin, terminal: false });
  let queue: Promise<void> = Promise.resolve();

  rl.on('line', (line) => {
    queue = queue.then(async () => {
      try {
        const out = await server.handleLine(line);
        if (out !== null) process.stdout.write(out);
      } catch (e) {
        process.stderr.write(`unexpected dispatch failure: ${(e as Error).message}\n`);
      }
    });
  });

  const shutdown = (): void => {
    server.close();
    process.exit(0);
  };
  rl.on('close', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (import.meta.main) {
  runServer(process.cwd());
}
