export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcSuccess { jsonrpc: '2.0'; id: string | number | null; result: unknown }
export interface JsonRpcFailure { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } }
export type JsonRpcResponse = JsonRpcSuccess | JsonRpcFailure;

export const ERROR_CODES = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export class JsonRpcParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JsonRpcParseError';
  }
}

export function parseMessage(line: string): JsonRpcRequest {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch (e) {
    throw new JsonRpcParseError(`invalid JSON: ${(e as Error).message}`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new JsonRpcParseError('message must be a JSON object');
  }
  const obj = data as Record<string, unknown>;
  if (obj.jsonrpc !== '2.0') throw new JsonRpcParseError('"jsonrpc" must be "2.0"');
  if (typeof obj.method !== 'string' || obj.method === '') {
    throw new JsonRpcParseError('"method" must be a non-empty string');
  }
  if (obj.id !== undefined && obj.id !== null && typeof obj.id !== 'string' && typeof obj.id !== 'number') {
    throw new JsonRpcParseError('"id" must be a string, number, or null');
  }
  return { jsonrpc: '2.0', id: obj.id as string | number | null | undefined, method: obj.method, params: obj.params };
}

export function serializeMessage(response: JsonRpcResponse): string {
  return `${JSON.stringify(response)}\n`;
}

export function isNotification(req: JsonRpcRequest): boolean {
  return req.id === undefined;
}

export function makeResult(id: string | number | null, result: unknown): JsonRpcSuccess {
  return { jsonrpc: '2.0', id, result };
}

export function makeError(id: string | number | null, code: number, message: string): JsonRpcFailure {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  validate: (args: unknown) => void;
  handler: (args: unknown) => Promise<unknown> | unknown;
}

export interface ServerInfo { name: string; version: string }

export function createDispatcher(tools: ToolDef[], serverInfo: ServerInfo) {
  const toolsByName = new Map(tools.map((t) => [t.name, t]));

  return async function dispatch(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const id = req.id ?? null;
    const notification = isNotification(req);
    const respond = (build: () => JsonRpcResponse): JsonRpcResponse | null => (notification ? null : build());

    if (req.method === 'notifications/initialized') return null;

    if (req.method === 'initialize') {
      return respond(() => makeResult(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo,
      }));
    }

    if (req.method === 'tools/list') {
      return respond(() => makeResult(id, {
        tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
      }));
    }

    if (req.method === 'tools/call') {
      const params = req.params as { name?: unknown; arguments?: unknown } | undefined;
      if (typeof params?.name !== 'string') {
        return respond(() => makeError(id, ERROR_CODES.INVALID_PARAMS, '"params.name" must be a string'));
      }
      const tool = toolsByName.get(params.name);
      if (tool === undefined) {
        return respond(() => makeError(id, ERROR_CODES.METHOD_NOT_FOUND, `unknown tool "${params.name}"`));
      }
      try {
        tool.validate(params.arguments);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return respond(() => makeError(id, ERROR_CODES.INVALID_PARAMS, message));
      }
      try {
        const output = await tool.handler(params.arguments);
        return respond(() => makeResult(id, { content: [{ type: 'text', text: JSON.stringify(output) }], isError: false }));
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return respond(() => makeResult(id, { content: [{ type: 'text', text: message }], isError: true }));
      }
    }

    return respond(() => makeError(id, ERROR_CODES.METHOD_NOT_FOUND, `unknown method "${req.method}"`));
  };
}
