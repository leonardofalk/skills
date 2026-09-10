export const DOCTOR_REQUIRED_TOOLS: readonly ['get_objects_summary'] = Object.freeze([
  'get_objects_summary',
]) as unknown as readonly ['get_objects_summary'];

export const SNAPSHOT_REQUIRED_TOOLS: readonly [
  'get_objects_summary',
  'get_object_detail_summary',
] = Object.freeze([
  'get_objects_summary',
  'get_object_detail_summary',
]) as unknown as readonly ['get_objects_summary', 'get_object_detail_summary'];

export interface McpToolDefinitionV1 {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpToolTextContentV1 {
  type: 'text';
  text: string;
}

export interface McpToolCallResultV1 {
  content: readonly McpToolTextContentV1[];
  structuredContent?: unknown;
}

export type ToolContractErrorCode =
  | 'tool_list_invalid'
  | 'required_tool_missing'
  | 'tool_result_invalid'
  | 'tool_result_error'
  | 'tool_payload_invalid';

export class ToolContractError extends Error {
  readonly code: ToolContractErrorCode;

  constructor(code: ToolContractErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'ToolContractError';
  }
}

const fail = (code: ToolContractErrorCode, message: string): never => {
  throw new ToolContractError(code, message);
};

const own = (value: object, key: string): boolean => Object.hasOwn(value, key);

function plainRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  try {
    return Object.getPrototypeOf(value) === Object.prototype ? value as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

function hasOnly(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function validName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value);
}

function immutableSchema(value: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...value };
  return Object.freeze(copy);
}

export function parseToolListResult(result: unknown): readonly McpToolDefinitionV1[] {
  const root = plainRecord(result);
  if (root === undefined || !hasOnly(root, ['tools']) || !Array.isArray(root.tools)) {
    return fail('tool_list_invalid', 'tool list is invalid');
  }

  const seen = new Set<string>();
  const tools: McpToolDefinitionV1[] = [];
  for (const item of root.tools) {
    const tool = plainRecord(item);
    if (tool === undefined || !hasOnly(tool, ['name', 'description', 'inputSchema', 'outputSchema', 'annotations']) || !validName(tool.name)) {
      return fail('tool_list_invalid', 'tool list is invalid');
    }
    if (seen.has(tool.name)) return fail('tool_list_invalid', 'tool list is invalid');
    if (own(tool, 'description') && typeof tool.description !== 'string') {
      return fail('tool_list_invalid', 'tool list is invalid');
    }
    const schema = own(tool, 'inputSchema') ? plainRecord(tool.inputSchema) : undefined;
    if (own(tool, 'inputSchema') && schema === undefined) {
      return fail('tool_list_invalid', 'tool list is invalid');
    }
    if (own(tool, 'outputSchema') && plainRecord(tool.outputSchema) === undefined) {
      return fail('tool_list_invalid', 'tool list is invalid');
    }
    if (own(tool, 'annotations') && plainRecord(tool.annotations) === undefined) {
      return fail('tool_list_invalid', 'tool list is invalid');
    }

    seen.add(tool.name);
    tools.push(Object.freeze({
      name: tool.name,
      ...(own(tool, 'description') ? { description: tool.description as string } : {}),
      ...(schema === undefined ? {} : { inputSchema: immutableSchema(schema) }),
    }));
  }
  return Object.freeze(tools);
}

export function requireTools(
  tools: readonly McpToolDefinitionV1[],
  required: readonly string[],
): void {
  const available = new Set(tools.map((tool) => tool.name));
  for (const name of required) {
    if (!available.has(name)) return fail('required_tool_missing', `required tool is missing: ${name}`);
  }
}

export function parseToolCallResult(result: unknown): McpToolCallResultV1 {
  const root = plainRecord(result);
  if (root === undefined || !hasOnly(root, ['content', 'structuredContent', 'isError']) || !Array.isArray(root.content) || root.content.length === 0) {
    return fail('tool_result_invalid', 'tool result is invalid');
  }
  if (own(root, 'isError') && typeof root.isError !== 'boolean') {
    return fail('tool_result_invalid', 'tool result is invalid');
  }
  if (root.isError === true) return fail('tool_result_error', 'tool returned an error');

  const content: McpToolTextContentV1[] = [];
  for (const item of root.content) {
    const block = plainRecord(item);
    if (block === undefined || !hasOnly(block, ['type', 'text']) || block.type !== 'text' || typeof block.text !== 'string' || block.text.length === 0) {
      return fail('tool_result_invalid', 'tool result is invalid');
    }
    content.push(Object.freeze({ type: 'text', text: block.text }));
  }
  return Object.freeze({
    content: Object.freeze(content),
    ...(own(root, 'structuredContent') ? { structuredContent: root.structuredContent } : {}),
  });
}

export function readToolPayload(result: McpToolCallResultV1): unknown {
  if (own(result, 'structuredContent')) return result.structuredContent;
  if (result.content.length !== 1) return fail('tool_payload_invalid', 'tool payload is invalid');
  const [block] = result.content;
  if (block?.type !== 'text' || typeof block.text !== 'string') {
    return fail('tool_payload_invalid', 'tool payload is invalid');
  }
  try {
    return JSON.parse(block.text) as unknown;
  } catch {
    return fail('tool_payload_invalid', 'tool payload is invalid');
  }
}
