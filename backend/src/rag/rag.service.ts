import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { DataSourceRef, RequestContext } from '../common/types';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { LLM_PROVIDER, LlmProvider } from '../models/llm.types';
import { stripThinking } from '../models/stream-filter';
import { AuditService } from '../audit/audit.service';
import { RetrievedChunk, VectorStoreService } from './vector-store.service';

export interface RetrievalResult {
  chunks: RetrievedChunk[];
  mode: 'hybrid' | 'keyword';
  warning?: string;
}

export interface RagAnswer {
  answer: string;
  sources: (DataSourceRef & { documentId: string; page?: number; score: number; excerpt: string })[];
  retrieval: RetrievalResult['mode'];
  warning?: string;
}

export const RAG_SYSTEM_PROMPT = `You answer questions using ONLY the provided company document excerpts.
Rules:
- Cite sources inline as [S1], [S2] matching the excerpt labels.
- If the excerpts do not contain the answer, say clearly: "I could not find this in the uploaded documents." Do not guess.
- Quote figures, dates and procedure steps exactly as written.
- Be concise and use Markdown (lists/tables) when helpful.`;

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);

  constructor(
    private readonly store: VectorStoreService,
    private readonly embeddings: EmbeddingsService,
    private readonly audit: AuditService,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async retrieve(ctx: RequestContext, question: string, opts: { topK?: number; documentIds?: string[]; minScore?: number } = {}): Promise<RetrievalResult> {
    let embedding: number[] | null = null;
    let warning: string | undefined;
    try {
      embedding = await this.embeddings.embedOne(question);
    } catch (err) {
      warning = `Semantic search unavailable (${(err as Error).message}); used keyword search only.`;
      this.logger.warn(warning);
    }
    const chunks = await this.store.search(ctx.clientId, {
      embedding,
      text: question,
      topK: opts.topK ?? this.config.ai.ragTopK,
      documentIds: opts.documentIds,
      minScore: opts.minScore ?? this.config.ai.ragMinScore,
    });
    return { chunks, mode: embedding ? 'hybrid' : 'keyword', warning };
  }

  /** Formats chunks for the prompt with [S#] labels. */
  formatContext(chunks: RetrievedChunk[]): string {
    return chunks
      .map((c, i) => `[S${i + 1}] ${c.documentTitle}${c.page ? ` (page ${c.page})` : ''}\n${c.content}`)
      .join('\n\n---\n\n');
  }

  toSources(chunks: RetrievedChunk[]): RagAnswer['sources'] {
    const now = new Date().toISOString();
    return chunks.map((c, i) => ({
      type: 'document' as const,
      name: `[S${i + 1}] ${c.documentTitle}`,
      detail: `${c.filename}${c.page ? `, page ${c.page}` : ''} · ${c.matchType} match ${c.score}`,
      asOf: now,
      documentId: c.documentId,
      page: c.page,
      score: c.score,
      excerpt: c.content.slice(0, 400),
    }));
  }

  async answer(ctx: RequestContext, question: string, opts: { topK?: number; documentIds?: string[] } = {}): Promise<RagAnswer> {
    const started = Date.now();
    const retrieval = await this.retrieve(ctx, question, opts);
    if (!retrieval.chunks.length) {
      await this.audit.log(ctx, { action: 'documents.query', input: { question }, outputSummary: 'no matches', status: 'ok', durationMs: Date.now() - started });
      return {
        answer: 'I could not find relevant information in the uploaded documents. Try different keywords or upload the relevant document.',
        sources: [],
        retrieval: retrieval.mode,
        warning: retrieval.warning,
      };
    }
    const result = await this.llm.chat({
      messages: [
        { role: 'system', content: RAG_SYSTEM_PROMPT },
        { role: 'user', content: `Document excerpts:\n\n${this.formatContext(retrieval.chunks)}\n\nQuestion: ${question}` },
      ],
      temperature: 0.1,
    });
    const answer = stripThinking(result.content);
    await this.audit.log(ctx, {
      action: 'documents.query',
      input: { question, documentIds: opts.documentIds },
      outputSummary: `${retrieval.chunks.length} chunks; ${answer.slice(0, 200)}`,
      status: 'ok',
      durationMs: Date.now() - started,
    });
    return { answer, sources: this.toSources(retrieval.chunks), retrieval: retrieval.mode, warning: retrieval.warning };
  }
}
