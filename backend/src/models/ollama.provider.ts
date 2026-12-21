import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { UpstreamError } from '../common/errors';
import {
  LlmChatChunk,
  LlmChatRequest,
  LlmChatResult,
  LlmMessage,
  LlmProvider,
  LlmToolCall,
  ModelStatus,
} from './llm.types';

interface OllamaMessage {
  role: string;
  content: string;
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> | string } }[];
  tool_name?: string;
  thinking?: string;
}

interface OllamaChatResponse {
  message?: OllamaMessage;
  done: boolean;
  error?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  total_duration?: number;
}

/**
 * Ollama provider (https://github.com/ollama/ollama/blob/main/docs/api.md).
 * Ollama must stay on a private network: only this backend talks to it.
 */
@Injectable()
export class OllamaProvider implements LlmProvider {
  readonly name = 'ollama';
  private readonly logger = new Logger(OllamaProvider.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get chatModel(): string {
    return this.config.ollama.chatModel;
  }

  private url(path: string): string {
    return `${this.config.ollama.baseUrl}${path}`;
  }

  private signal(external?: AbortSignal, timeoutMs = this.config.ollama.requestTimeoutMs): AbortSignal {
    const timeout = AbortSignal.timeout(timeoutMs);
    return external ? AbortSignal.any([external, timeout]) : timeout;
  }

  private toOllamaMessages(messages: LlmMessage[]): OllamaMessage[] {
    return messages.map((m) => {
      const out: OllamaMessage = { role: m.role, content: m.content };
      if (m.toolCalls?.length) out.tool_calls = m.toolCalls.map((t) => ({ function: { name: t.name, arguments: t.arguments } }));
      if (m.toolName) out.tool_name = m.toolName;
      return out;
    });
  }

  private body(req: LlmChatRequest, stream: boolean): string {
    const o = this.config.ollama;
    const body: Record<string, unknown> = {
      model: req.model ?? o.chatModel,
      messages: this.toOllamaMessages(req.messages),
      stream,
      keep_alive: o.keepAlive,
      options: {
        temperature: req.temperature ?? o.temperature,
        num_ctx: o.numCtx,
        ...(req.maxTokens ? { num_predict: req.maxTokens } : {}),
      },
    };
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
    }
    if (req.format) body.format = req.format;
    if (o.think !== undefined) body.think = o.think;
    return JSON.stringify(body);
  }

  private parseToolCalls(msg?: OllamaMessage): LlmToolCall[] {
    return (msg?.tool_calls ?? []).map((tc) => {
      let args = tc.function.arguments;
      if (typeof args === 'string') {
        try {
          args = JSON.parse(args) as Record<string, unknown>;
        } catch {
          args = {};
        }
      }
      return { name: tc.function.name, arguments: (args ?? {}) as Record<string, unknown> };
    });
  }

  private async post(path: string, body: string, signal?: AbortSignal): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(this.url(path), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: this.signal(signal),
      });
    } catch (err) {
      const e = err as Error;
      if (e.name === 'AbortError' && signal?.aborted) throw e;
      throw new UpstreamError(
        `Cannot reach Ollama at ${this.config.ollama.baseUrl} (${e.message}). Is "ollama serve" running?`,
      );
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (res.status === 404 && /model/i.test(text)) {
        throw new UpstreamError(`Model not installed in Ollama. Run: ollama pull ${this.config.ollama.chatModel} (${text})`);
      }
      throw new UpstreamError(`Ollama returned HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    return res;
  }

  async chat(req: LlmChatRequest, signal?: AbortSignal): Promise<LlmChatResult> {
    const res = await this.post('/api/chat', this.body(req, false), signal);
    const json = (await res.json()) as OllamaChatResponse;
    if (json.error) throw new UpstreamError(`Ollama error: ${json.error}`);
    return {
      content: json.message?.content ?? '',
      toolCalls: this.parseToolCalls(json.message),
      stats: {
        promptTokens: json.prompt_eval_count,
        completionTokens: json.eval_count,
        totalDurationMs: json.total_duration ? Math.round(json.total_duration / 1e6) : undefined,
      },
    };
  }

  async *chatStream(req: LlmChatRequest, signal?: AbortSignal): AsyncIterable<LlmChatChunk> {
    const res = await this.post('/api/chat', this.body(req, true), signal);
    if (!res.body) throw new UpstreamError('Ollama returned an empty stream');
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(part, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        const chunk = this.parseLine(line);
        if (chunk) yield chunk;
      }
    }
    const tail = buffer.trim();
    if (tail) {
      const chunk = this.parseLine(tail);
      if (chunk) yield chunk;
    }
  }

  private parseLine(line: string): LlmChatChunk | null {
    let json: OllamaChatResponse;
    try {
      json = JSON.parse(line) as OllamaChatResponse;
    } catch {
      this.logger.warn(`Unparseable Ollama stream line: ${line.slice(0, 120)}`);
      return null;
    }
    if (json.error) throw new UpstreamError(`Ollama error: ${json.error}`);
    const toolCalls = this.parseToolCalls(json.message);
    return {
      content: json.message?.content || undefined,
      toolCalls: toolCalls.length ? toolCalls : undefined,
      done: json.done,
      stats: json.done
        ? {
            promptTokens: json.prompt_eval_count,
            completionTokens: json.eval_count,
            totalDurationMs: json.total_duration ? Math.round(json.total_duration / 1e6) : undefined,
          }
        : undefined,
    };
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (!texts.length) return [];
    const res = await this.post(
      '/api/embed',
      JSON.stringify({ model: this.config.ollama.embeddingModel, input: texts, keep_alive: this.config.ollama.keepAlive }),
      signal,
    );
    const json = (await res.json()) as { embeddings?: number[][]; error?: string };
    if (json.error || !json.embeddings) throw new UpstreamError(`Ollama embedding error: ${json.error ?? 'no embeddings returned'}`);
    return json.embeddings;
  }

  async status(): Promise<ModelStatus> {
    const o = this.config.ollama;
    const base: ModelStatus = {
      provider: this.name,
      reachable: false,
      baseUrl: o.baseUrl.replace(/\/\/[^@/]*@/, '//'),
      chatModel: { name: o.chatModel, available: false, loaded: false },
      embeddingModel: { name: o.embeddingModel, available: false },
      installedModels: [],
      checkedAt: new Date().toISOString(),
    };
    try {
      const signal = AbortSignal.timeout(4000);
      const [tagsRes, psRes, versionRes] = await Promise.all([
        fetch(this.url('/api/tags'), { signal }),
        fetch(this.url('/api/ps'), { signal }).catch(() => null),
        fetch(this.url('/api/version'), { signal }).catch(() => null),
      ]);
      if (!tagsRes.ok) throw new Error(`HTTP ${tagsRes.status}`);
      const tags = (await tagsRes.json()) as { models?: { name: string; size?: number; details?: { parameter_size?: string; quantization_level?: string } }[] };
      const ps = psRes?.ok ? ((await psRes.json()) as { models?: { name: string }[] }) : { models: [] };
      const version = versionRes?.ok ? ((await versionRes.json()) as { version?: string }).version : undefined;
      const models = tags.models ?? [];
      const match = (want: string) => (name: string) => name === want || name === `${want}:latest` || name.split(':')[0] === want;
      const chat = models.find((m) => match(o.chatModel)(m.name));
      return {
        ...base,
        reachable: true,
        version,
        installedModels: models.map((m) => m.name),
        chatModel: {
          name: o.chatModel,
          available: Boolean(chat),
          loaded: (ps.models ?? []).some((m) => match(o.chatModel)(m.name)),
          sizeBytes: chat?.size,
          parameterSize: chat?.details?.parameter_size,
          quantization: chat?.details?.quantization_level,
        },
        embeddingModel: { name: o.embeddingModel, available: models.some((m) => match(o.embeddingModel)(m.name)) },
      };
    } catch (err) {
      return { ...base, error: `Ollama not reachable: ${(err as Error).message}` };
    }
  }
}
