import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { MessageAttachments, RequestContext } from '../common/types';
import { todayInTz } from '../common/dates';
import { ClientsService } from '../clients/clients.service';
import { AdapterFactoryService } from '../adapters/adapter-factory.service';
import { AuditService } from '../audit/audit.service';
import { ConversationsService } from '../chat/conversations.service';
import { DocumentsService } from '../documents/documents.service';
import { LLM_PROVIDER, LlmMessage, LlmProvider, LlmToolCall } from '../models/llm.types';
import { ModelOutputFilter } from '../models/stream-filter';
import { VectorStoreService } from '../rag/vector-store.service';
import { ToolExecution, ToolExecutorService } from '../tools/tool-executor.service';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { ToolContext } from '../tools/tool.types';
import { routeIntent } from './intent-router';
import { buildSystemPrompt } from './prompts';

export type ChatEvent =
  | { type: 'start'; conversationId: string; userMessageId: string; model: string }
  | { type: 'tool_start'; name: string; args: Record<string, unknown> }
  | { type: 'tool_end'; name: string; ok: boolean; summary?: string; error?: string; durationMs: number }
  | { type: 'attachments'; attachments: MessageAttachments }
  | { type: 'token'; text: string }
  | { type: 'done'; conversationId: string; messageId: string; content: string; attachments: MessageAttachments; model: string; durationMs: number }
  | { type: 'error'; message: string };

export interface ChatInput {
  message: string;
  conversationId?: string;
  attachmentIds?: string[];
}

const MAX_TOOL_PAYLOAD_CHARS = 12000;

/**
 * The AI engine core: builds context, lets the local model call approved
 * tools, streams the grounded answer and records everything.
 */
@Injectable()
export class OrchestratorService {
  private readonly logger = new Logger(OrchestratorService.name);

  constructor(
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly clients: ClientsService,
    private readonly adapterFactory: AdapterFactoryService,
    private readonly registry: ToolRegistryService,
    private readonly executor: ToolExecutorService,
    private readonly conversations: ConversationsService,
    private readonly documents: DocumentsService,
    private readonly vectors: VectorStoreService,
    private readonly audit: AuditService,
  ) {}

  async run(ctx: RequestContext, input: ChatInput, emit: (e: ChatEvent) => void, signal?: AbortSignal): Promise<Extract<ChatEvent, { type: 'done' }>> {
    const started = Date.now();
    const client = await this.clients.get(ctx.clientId);
    const cfg = client.config ?? {};
    const timezone = cfg.timezone ?? process.env.DEFAULT_TIMEZONE ?? 'UTC';
    const currency = cfg.currency ?? process.env.DEFAULT_CURRENCY ?? 'USD';
    const today = todayInTz(timezone);
    const adapters = this.adapterFactory.adapters(client);

    // Conversation + history
    const conversation = input.conversationId
      ? await this.conversations.assertOwned(ctx, input.conversationId)
      : await this.conversations.create(ctx, input.message.replace(/\s+/g, ' ').slice(0, 60));
    const history = input.conversationId ? await this.conversations.messages(ctx, conversation.id, this.config.ai.historyMessages) : [];

    const attachmentIds = [...new Set(input.attachmentIds ?? [])].slice(0, 5);
    const attachedDocs = await Promise.all(attachmentIds.map((id) => this.documents.get(ctx, id)));
    const userMsg = await this.conversations.addMessage(ctx, conversation.id, 'user', input.message, {
      documents: attachedDocs.map((d) => ({ id: d.id, filename: d.filename })),
    });
    emit({ type: 'start', conversationId: conversation.id, userMessageId: userMsg.id, model: this.llm.chatModel });

    // Tools available to THIS user for THIS client
    const tools = this.registry.available(ctx.permissions, adapters, cfg);
    const allowed = new Set(tools.map((t) => t.name));
    const tc: ToolContext = { ctx, adapters, clientConfig: cfg, timezone, currency, today, attachmentIds };

    const hasDocuments = await this.vectors.hasDocuments(ctx.clientId).catch(() => false);
    const messages: LlmMessage[] = [
      {
        role: 'system',
        content: buildSystemPrompt({
          companyName: cfg.companyName ?? client.name,
          today,
          timezone,
          currency,
          toolNames: tools.map((t) => t.name),
          hasDocuments,
          config: cfg,
        }),
      },
      ...history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content.slice(0, 4000) })),
      {
        role: 'user',
        content: attachedDocs.length
          ? `${input.message}\n\n[Attached documents: ${attachedDocs.map((d) => `"${d.title}" (id ${d.id}, ${d.status})`).join('; ')}]`
          : input.message,
      },
    ];

    const attachments: MessageAttachments = { tables: [], charts: [], sources: [], downloads: [], toolCalls: [] };
    const executions: ToolExecution[] = [];
    const cache = new Map<string, ToolExecution>();

    const runTools = async (calls: LlmToolCall[]) => {
      messages.push({ role: 'assistant', content: '', toolCalls: calls });
      for (const call of calls) {
        const key = `${call.name}:${JSON.stringify(call.arguments ?? {})}`;
        emit({ type: 'tool_start', name: call.name, args: call.arguments ?? {} });
        let exec = cache.get(key);
        if (!exec) {
          exec = await this.executor.execute(call.name, call.arguments, tc, allowed);
          cache.set(key, exec);
          executions.push(exec);
          this.collect(attachments, exec);
          emit({
            type: 'attachments',
            attachments: {
              tables: exec.result?.tables,
              charts: exec.result?.charts,
              sources: exec.result?.sources,
              downloads: exec.result?.downloads,
            },
          });
        }
        emit({ type: 'tool_end', name: call.name, ok: exec.ok, summary: exec.result?.summary, error: exec.error, durationMs: exec.durationMs });
        const payload = exec.ok
          ? JSON.stringify({ ok: true, summary: exec.result!.summary, data: exec.result!.data })
          : JSON.stringify({ ok: false, error: exec.error });
        messages.push({ role: 'tool', toolName: call.name, content: payload.slice(0, MAX_TOOL_PAYLOAD_CHARS) });
      }
    };

    let content = '';
    let failure: string | undefined;
    try {
      if (this.config.ai.toolRouter === 'prefetch') {
        const routed = routeIntent(input.message, { hasAttachments: attachmentIds.length > 0, available: allowed });
        if (routed.length) await runTools(routed);
      }

      for (let round = 0; ; round++) {
        if (signal?.aborted) throw new Error('Request aborted by client');
        const allowTools = tools.length > 0 && round < this.config.ai.maxToolRounds;
        const filter = new ModelOutputFilter();
        const nativeCalls: LlmToolCall[] = [];
        let roundText = '';
        for await (const chunk of this.llm.chatStream({ messages, tools: allowTools ? this.registry.toLlmTools(tools) : undefined }, signal)) {
          if (chunk.toolCalls) nativeCalls.push(...chunk.toolCalls);
          if (chunk.content) {
            const visible = filter.push(chunk.content);
            if (visible) {
              roundText += visible;
              emit({ type: 'token', text: visible });
            }
          }
        }
        const tail = filter.flush();
        if (tail) {
          roundText += tail;
          emit({ type: 'token', text: tail });
        }
        content += roundText;
        const calls = [...nativeCalls, ...filter.toolCalls];
        if (calls.length && allowTools) {
          if (roundText) messages.push({ role: 'assistant', content: roundText });
          await runTools(calls);
          if (content && !content.endsWith('\n')) {
            content += '\n\n';
            emit({ type: 'token', text: '\n\n' });
          }
          continue;
        }
        break;
      }
    } catch (err) {
      failure = (err as Error).message;
      this.logger.warn(`Chat failed for client ${ctx.clientSlug}: ${failure}`);
    }

    if (failure) {
      const fallback = this.fallbackAnswer(executions, failure);
      emit({ type: 'token', text: (content ? '\n\n' : '') + fallback });
      content += (content ? '\n\n' : '') + fallback;
    }
    if (!content.trim()) {
      content = executions.length
        ? this.fallbackAnswer(executions)
        : 'I could not produce an answer. Please rephrase the question.';
      emit({ type: 'token', text: content });
    }

    const finalAttachments = this.compact(attachments);
    const saved = await this.conversations.addMessage(ctx, conversation.id, 'assistant', content, finalAttachments, this.llm.chatModel);
    const durationMs = Date.now() - started;
    await this.audit.log(ctx, {
      action: 'chat',
      input: { conversationId: conversation.id, message: input.message, attachmentIds },
      outputSummary: `${executions.length} tool calls; ${failure ? `model error: ${failure}` : content.slice(0, 300)}`,
      status: failure && !executions.length ? 'error' : 'ok',
      durationMs,
    });
    const done = {
      type: 'done' as const,
      conversationId: conversation.id,
      messageId: saved.id,
      content,
      attachments: finalAttachments,
      model: this.llm.chatModel,
      durationMs,
    };
    emit(done);
    return done;
  }

  private collect(a: MessageAttachments, exec: ToolExecution): void {
    a.toolCalls!.push({ name: exec.name, args: exec.args, ok: exec.ok, durationMs: exec.durationMs, error: exec.error });
    if (!exec.result) return;
    a.tables!.push(...(exec.result.tables ?? []).map((t) => ({ ...t, rows: t.rows.slice(0, 1000) })));
    a.charts!.push(...(exec.result.charts ?? []));
    a.sources!.push(...exec.result.sources);
    a.downloads!.push(...(exec.result.downloads ?? []));
  }

  private compact(a: MessageAttachments): MessageAttachments {
    const out: MessageAttachments = {};
    for (const [k, v] of Object.entries(a)) if (Array.isArray(v) && v.length) (out as Record<string, unknown>)[k] = v;
    return out;
  }

  /** Deterministic answer when the model is offline: still grounded, still useful. */
  private fallbackAnswer(executions: ToolExecution[], error?: string): string {
    const lines: string[] = [];
    if (error) {
      lines.push(`⚠️ **The local AI model is unavailable** (${error}).`);
    }
    const ok = executions.filter((e) => e.ok && e.result);
    if (ok.length) {
      lines.push(error ? 'Here is the data retrieved directly from your systems:' : '**Summary of retrieved data:**');
      for (const e of ok) lines.push(`- ${e.result!.summary}`);
      lines.push('', 'The detailed tables and charts are shown below.');
    }
    for (const e of executions.filter((x) => !x.ok)) lines.push(`- ${e.name}: ${e.error}`);
    if (!ok.length && error) lines.push('Please check that Ollama is running (`ollama serve`) and the model is pulled, then try again.');
    return lines.join('\n');
  }
}
