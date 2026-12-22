/** Provider-neutral LLM types. The engine talks to models only through LlmProvider. */
export interface LlmToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: LlmToolCall[];
  toolName?: string;
}

export interface JsonSchema {
  type: string;
  properties?: Record<string, unknown>;
  required?: string[];
  [k: string]: unknown;
}

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface LlmChatRequest {
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  temperature?: number;
  /** 'json' or a JSON schema for structured output. */
  format?: 'json' | JsonSchema;
  model?: string;
  maxTokens?: number;
}

export interface LlmChatChunk {
  content?: string;
  toolCalls?: LlmToolCall[];
  done: boolean;
  stats?: { promptTokens?: number; completionTokens?: number; totalDurationMs?: number };
}

export interface LlmChatResult {
  content: string;
  toolCalls: LlmToolCall[];
  stats?: LlmChatChunk['stats'];
}

export interface ModelStatus {
  provider: string;
  reachable: boolean;
  baseUrl: string;
  version?: string;
  chatModel: { name: string; available: boolean; loaded: boolean; sizeBytes?: number; parameterSize?: string; quantization?: string };
  embeddingModel: { name: string; available: boolean };
  installedModels: string[];
  error?: string;
  checkedAt: string;
}

export interface LlmProvider {
  readonly name: string;
  readonly chatModel: string;
  chat(req: LlmChatRequest, signal?: AbortSignal): Promise<LlmChatResult>;
  chatStream(req: LlmChatRequest, signal?: AbortSignal): AsyncIterable<LlmChatChunk>;
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
  status(): Promise<ModelStatus>;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
