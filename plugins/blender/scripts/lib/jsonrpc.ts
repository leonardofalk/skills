export type JsonRpcId = string | number;
export interface JsonRpcRequestV2 { jsonrpc: '2.0'; id: JsonRpcId; method: string; params?: unknown; }
export interface JsonRpcNotificationV2 { jsonrpc: '2.0'; method: string; params?: unknown; }
export interface JsonRpcSuccessV2 { jsonrpc: '2.0'; id: JsonRpcId; result: unknown; }
export interface JsonRpcFailureV2 { jsonrpc: '2.0'; id: JsonRpcId; error: { code: number; message: string; data?: unknown }; }
export type JsonRpcResponseV2 = JsonRpcSuccessV2 | JsonRpcFailureV2;
export const MAX_JSONRPC_LINE_BYTES = 1_048_576 as const;
export type JsonRpcFrameErrorCode = 'jsonrpc_invalid_frame' | 'jsonrpc_invalid_response' | 'jsonrpc_response_id_mismatch';
export class JsonRpcFrameError extends Error {
  readonly code: JsonRpcFrameErrorCode;

  constructor(code: JsonRpcFrameErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'JsonRpcFrameError';
  }
}

const fail = (code: JsonRpcFrameErrorCode, message: string): never => { throw new JsonRpcFrameError(code, message); };
const record = (value: unknown): Record<string, unknown> | undefined => typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const id = (value: unknown): value is JsonRpcId => (typeof value === 'string' && value.length > 0) || (typeof value === 'number' && Number.isFinite(value));
const method = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && !/[\u0000\r\n]/.test(value);
const only = (value: Record<string, unknown>, names: string[]): boolean => Object.keys(value).every((name) => names.includes(name));

function jsonValue(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.every((item) => jsonValue(item, seen));
    return Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every((item) => jsonValue(item, seen));
  } finally { seen.delete(value); }
}

function serialize(message: JsonRpcRequestV2 | JsonRpcNotificationV2): string {
  let line: string;
  try {
    if (!jsonValue(message)) return fail('jsonrpc_invalid_frame', 'JSON-RPC message is not JSON-serializable');
    const output = JSON.stringify(message);
    if (typeof output !== 'string') return fail('jsonrpc_invalid_frame', 'JSON-RPC message is not JSON-serializable');
    line = output;
  } catch { return fail('jsonrpc_invalid_frame', 'JSON-RPC message is not JSON-serializable'); }
  if (Buffer.byteLength(line, 'utf8') > MAX_JSONRPC_LINE_BYTES) return fail('jsonrpc_invalid_frame', 'JSON-RPC frame exceeds the byte limit');
  return `${line}\n`;
}

export function encodeRequest(idValue: JsonRpcId, methodValue: string, params?: unknown): string {
  if (!id(idValue) || !method(methodValue)) return fail('jsonrpc_invalid_frame', 'JSON-RPC request is invalid');
  return serialize({ jsonrpc: '2.0', id: idValue, method: methodValue, ...(params === undefined ? {} : { params }) });
}

export function encodeNotification(methodValue: string, params?: unknown): string {
  if (!method(methodValue)) return fail('jsonrpc_invalid_frame', 'JSON-RPC notification is invalid');
  return serialize({ jsonrpc: '2.0', method: methodValue, ...(params === undefined ? {} : { params }) });
}

export function decodeResponseLine(line: string, expectedId: JsonRpcId): JsonRpcResponseV2 {
  if (line.includes('\r') || line.includes('\n') || Buffer.byteLength(line, 'utf8') > MAX_JSONRPC_LINE_BYTES) return fail('jsonrpc_invalid_frame', 'JSON-RPC frame is not one bounded line');
  let value: unknown; try { value = JSON.parse(line); } catch { return fail('jsonrpc_invalid_frame', 'JSON-RPC frame is not valid JSON'); }
  const response = record(value);
  if (response === undefined || response.jsonrpc !== '2.0' || !id(response.id)) return fail('jsonrpc_invalid_response', 'JSON-RPC response is invalid');
  const hasResult = Object.hasOwn(response, 'result');
  const hasError = Object.hasOwn(response, 'error');
  if (hasResult === hasError) return fail('jsonrpc_invalid_response', 'JSON-RPC response is invalid');
  if (hasResult && only(response, ['jsonrpc', 'id', 'result'])) {
    if (response.id !== expectedId) return fail('jsonrpc_response_id_mismatch', 'JSON-RPC response id does not match the request');
    return { jsonrpc: '2.0', id: response.id, result: response.result };
  }
  const error = record(response.error);
  if (!hasError || !only(response, ['jsonrpc', 'id', 'error']) || error === undefined || !only(error, ['code', 'message', 'data']) || typeof error.code !== 'number' || !Number.isFinite(error.code) || typeof error.message !== 'string') return fail('jsonrpc_invalid_response', 'JSON-RPC response is invalid');
  if (response.id !== expectedId) return fail('jsonrpc_response_id_mismatch', 'JSON-RPC response id does not match the request');
  return { jsonrpc: '2.0', id: response.id, error: { code: error.code, message: error.message, ...(Object.hasOwn(error, 'data') ? { data: error.data } : {}) } };
}
