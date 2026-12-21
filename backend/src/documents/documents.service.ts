import { BadRequestException, Inject, Injectable, Logger, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { DatabaseService } from '../database/database.service';
import { RequestContext } from '../common/types';
import { AuditService } from '../audit/audit.service';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { LLM_PROVIDER, LlmProvider } from '../models/llm.types';
import { stripThinking } from '../models/stream-filter';
import { chunkText } from '../rag/chunker';
import { VectorStoreService } from '../rag/vector-store.service';
import { buildExtractors, ExtractedDocument, Extractor, SUPPORTED_EXTENSIONS, ext } from './extractors';
import { extractInvoice, InvoiceExtraction } from './invoice-extractor';

export interface UploadedFileLike {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface DocumentRow {
  id: string;
  filename: string;
  title: string;
  mime_type: string;
  size_bytes: number;
  category: string;
  tags: string[];
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  page_count: number | null;
  chunk_count: number;
  metadata: Record<string, unknown>;
  created_at: string;
  uploaded_by: string | null;
}

const LIST_COLUMNS = `id, filename, title, mime_type, size_bytes, category, tags, status, error, page_count, chunk_count,
  metadata - 'tables' AS metadata, created_at, uploaded_by`;

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);
  private readonly extractors: Extractor[];

  constructor(
    private readonly db: DatabaseService,
    private readonly store: VectorStoreService,
    private readonly embeddings: EmbeddingsService,
    private readonly audit: AuditService,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.extractors = buildExtractors(config.ocr);
  }

  private safeName(name: string): string {
    // Multer decodes multipart filenames as latin1; restore UTF-8 names.
    const decoded = /[\u0080-\u00ff]/.test(name) ? Buffer.from(name, 'latin1').toString('utf8') : name;
    return path.basename(decoded).replace(/[^\w.\- ()]/g, '_').slice(0, 200) || 'document';
  }

  async upload(
    ctx: RequestContext,
    file: UploadedFileLike,
    meta: { title?: string; category?: string; tags?: string[] } = {},
    wait = true,
  ): Promise<DocumentRow & { duplicate?: boolean; warnings?: string[] }> {
    if (!file?.buffer?.length) throw new BadRequestException('No file uploaded (multipart field "file")');
    if (file.size > this.config.storage.maxUploadMb * 1024 * 1024) {
      throw new PayloadTooLargeException(`File exceeds ${this.config.storage.maxUploadMb} MB`);
    }
    const filename = this.safeName(file.originalname);
    if (!SUPPORTED_EXTENSIONS.includes(ext(filename))) {
      throw new BadRequestException(`Unsupported file type ".${ext(filename)}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}`);
    }
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');

    const existing = await this.db.withTenant(ctx.clientId, (q) =>
      q.one<DocumentRow>(`SELECT ${LIST_COLUMNS} FROM ai_documents WHERE client_id = $1 AND sha256 = $2 AND status = 'ready' LIMIT 1`, [
        ctx.clientId,
        sha256,
      ]),
    );
    if (existing) return { ...existing, duplicate: true };

    const doc = await this.db.withTenant(ctx.clientId, (q) =>
      q.one<DocumentRow>(
        `INSERT INTO ai_documents (client_id, uploaded_by, filename, title, mime_type, size_bytes, sha256, category, tags)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${LIST_COLUMNS}`,
        [
          ctx.clientId,
          ctx.userId,
          filename,
          (meta.title || filename.replace(/\.[^.]+$/, '')).slice(0, 300),
          file.mimetype || 'application/octet-stream',
          file.size,
          sha256,
          (meta.category || 'general').slice(0, 50),
          (meta.tags ?? []).slice(0, 20),
        ],
      ),
    );
    if (!doc) throw new Error('Failed to create document');

    await this.saveOriginal(ctx.clientId, doc.id, filename, file.buffer);
    const job = this.process(ctx, doc.id, filename, file);
    if (!wait) {
      job.catch(() => undefined);
      return doc;
    }
    const warnings = await job;
    const final = await this.get(ctx, doc.id);
    return { ...final, warnings };
  }

  private async saveOriginal(clientId: string, id: string, filename: string, buffer: Buffer): Promise<void> {
    const dir = path.resolve(this.config.storage.dir, clientId, 'documents');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${id}.${ext(filename) || 'bin'}`), buffer);
  }

  async originalPath(ctx: RequestContext, id: string): Promise<{ filePath: string; filename: string; mimeType: string }> {
    const doc = await this.get(ctx, id);
    return {
      filePath: path.resolve(this.config.storage.dir, ctx.clientId, 'documents', `${doc.id}.${ext(doc.filename) || 'bin'}`),
      filename: doc.filename,
      mimeType: doc.mime_type,
    };
  }

  /** Extract → chunk → embed → store. Returns warnings. */
  private async process(ctx: RequestContext, id: string, filename: string, file: UploadedFileLike): Promise<string[]> {
    const started = Date.now();
    try {
      const extractor = this.extractors.find((e) => e.supports(file.mimetype || '', filename));
      if (!extractor) throw new Error('No extractor for this file type');
      const extracted: ExtractedDocument = await extractor.extract(file.buffer, filename);
      const warnings = [...extracted.warnings];
      const chunks = chunkText(extracted.text);

      let vectors: (number[] | null)[] = chunks.map(() => null);
      if (chunks.length) {
        try {
          vectors = await this.embeddings.embed(chunks.map((c) => `${extracted.metadata?.title ?? ''}\n${c.content}`.trim()));
        } catch (err) {
          warnings.push(`Embeddings unavailable (${(err as Error).message}); the document is searchable by keywords only. Re-index later.`);
        }
      }
      const metadata = {
        ...extracted.metadata,
        warnings,
        embeddingModel: vectors.some(Boolean) ? this.embeddings.model : null,
        tables: extracted.tables?.map((t) => ({ ...t, rows: t.rows.slice(0, 1000) })),
      };
      await this.db.withTenant(ctx.clientId, async (q) => {
        await q.query(`DELETE FROM ai_document_chunks WHERE document_id = $1`, [id]);
        await this.store.insertChunks(q, ctx.clientId, id, chunks, vectors);
        await q.query(
          `UPDATE ai_documents SET status = 'ready', error = NULL, text_content = $2, page_count = $3, chunk_count = $4,
             metadata = $5, updated_at = now() WHERE id = $1`,
          [id, extracted.text.slice(0, 2_000_000), extracted.pageCount ?? null, chunks.length, JSON.stringify(metadata)],
        );
      });
      await this.audit.log(ctx, {
        action: 'documents.upload',
        input: { documentId: id, filename },
        outputSummary: `${chunks.length} chunks${warnings.length ? `; ${warnings.join(' ')}` : ''}`,
        status: 'ok',
        durationMs: Date.now() - started,
      });
      return warnings;
    } catch (err) {
      const message = (err as Error).message;
      this.logger.warn(`Document ${id} failed: ${message}`);
      await this.db
        .withTenant(ctx.clientId, (q) => q.query(`UPDATE ai_documents SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`, [id, message]))
        .catch(() => undefined);
      await this.audit.log(ctx, { action: 'documents.upload', input: { documentId: id, filename }, outputSummary: message, status: 'error', durationMs: Date.now() - started });
      return [message];
    }
  }

  async reindex(ctx: RequestContext, id: string): Promise<DocumentRow & { warnings: string[] }> {
    const original = await this.originalPath(ctx, id);
    const buffer = await fs.readFile(original.filePath).catch(() => {
      throw new NotFoundException('Original file is no longer stored; upload it again');
    });
    const warnings = await this.process(ctx, id, original.filename, {
      originalname: original.filename,
      mimetype: original.mimeType,
      size: buffer.length,
      buffer,
    });
    return { ...(await this.get(ctx, id)), warnings };
  }

  async list(ctx: RequestContext, opts: { search?: string; category?: string; limit?: number } = {}): Promise<DocumentRow[]> {
    const params: unknown[] = [ctx.clientId];
    let where = 'client_id = $1';
    if (opts.search) {
      params.push(`%${opts.search}%`);
      where += ` AND (title ILIKE $${params.length} OR filename ILIKE $${params.length})`;
    }
    if (opts.category) {
      params.push(opts.category);
      where += ` AND category = $${params.length}`;
    }
    params.push(Math.min(opts.limit ?? 200, 500));
    return this.db.withTenant(ctx.clientId, (q) =>
      q.query<DocumentRow>(`SELECT ${LIST_COLUMNS} FROM ai_documents WHERE ${where} ORDER BY created_at DESC LIMIT $${params.length}`, params),
    );
  }

  async get(ctx: RequestContext, id: string): Promise<DocumentRow> {
    const doc = await this.db.withTenant(ctx.clientId, (q) =>
      q.one<DocumentRow>(`SELECT ${LIST_COLUMNS} FROM ai_documents WHERE id = $1 AND client_id = $2`, [id, ctx.clientId]),
    );
    if (!doc) throw new NotFoundException('Document not found');
    return doc;
  }

  async getContent(ctx: RequestContext, id: string): Promise<{ doc: DocumentRow; text: string; tables: NonNullable<ExtractedDocument['tables']> }> {
    const row = await this.db.withTenant(ctx.clientId, (q) =>
      q.one<{ text_content: string | null; tables: ExtractedDocument['tables'] | null }>(
        `SELECT text_content, metadata->'tables' AS tables FROM ai_documents WHERE id = $1 AND client_id = $2`,
        [id, ctx.clientId],
      ),
    );
    if (!row) throw new NotFoundException('Document not found');
    return { doc: await this.get(ctx, id), text: row.text_content ?? '', tables: row.tables ?? [] };
  }

  async remove(ctx: RequestContext, id: string): Promise<void> {
    const original = await this.originalPath(ctx, id);
    await this.db.withTenant(ctx.clientId, (q) => q.query(`DELETE FROM ai_documents WHERE id = $1 AND client_id = $2`, [id, ctx.clientId]));
    await fs.unlink(original.filePath).catch(() => undefined);
    await this.audit.log(ctx, { action: 'documents.delete', input: { documentId: id }, status: 'ok' });
  }

  async extractInvoice(ctx: RequestContext, id: string): Promise<InvoiceExtraction & { document: { id: string; title: string } }> {
    const started = Date.now();
    const { doc, text } = await this.getContent(ctx, id);
    const result = await extractInvoice(this.llm, text.replace(/\[\[page:\d+\]\]/g, ''));
    await this.audit.log(ctx, {
      action: 'documents.extract_invoice',
      input: { documentId: id },
      outputSummary: `${result.method}: ${result.data.invoice_number ?? '?'} total ${result.data.total_amount ?? '?'}`,
      status: 'ok',
      durationMs: Date.now() - started,
    });
    return { ...result, document: { id: doc.id, title: doc.title } };
  }

  /** Quick structured profile + AI summary of a document. */
  async analyze(ctx: RequestContext, id: string, question?: string): Promise<Record<string, unknown>> {
    const { doc, text, tables } = await this.getContent(ctx, id);
    const profile = tables.map((t) => profileTable(t));
    const clean = text.replace(/\[\[page:\d+\]\]/g, '');
    let summary: string | null = null;
    let warning: string | undefined;
    if (clean.trim()) {
      try {
        const res = await this.llm.chat({
          messages: [
            {
              role: 'system',
              content:
                'You analyse business documents for an ERP user. Base every statement on the document text only; if something is not in the text, say so. Use Markdown.',
            },
            {
              role: 'user',
              content: `Document "${doc.title}" (${doc.filename}).${profile.length ? `\nSpreadsheet profile: ${JSON.stringify(profile).slice(0, 3000)}` : ''}\n\nText (may be truncated):\n${clean.slice(0, 10000)}\n\n${question ?? 'Summarise the key points, figures, dates and any action items.'}`,
            },
          ],
          temperature: 0.2,
        });
        summary = stripThinking(res.content);
      } catch (err) {
        warning = `AI summary unavailable: ${(err as Error).message}`;
      }
    }
    return { document: doc, profile, summary, warning, textLength: clean.length };
  }
}

/** Column statistics for spreadsheet analysis (no AI involved, exact numbers). */
export function profileTable(t: { name: string; headers: string[]; rows: Record<string, unknown>[]; totalRows: number }) {
  const columns = t.headers.map((h) => {
    const values = t.rows.map((r) => r[h]).filter((v) => v !== null && v !== undefined && v !== '');
    const nums = values.map((v) => Number(String(v).replace(/,/g, ''))).filter((v) => Number.isFinite(v));
    const numeric = values.length > 0 && nums.length / values.length > 0.8;
    return {
      name: h,
      filled: values.length,
      empty: t.rows.length - values.length,
      type: numeric ? 'number' : 'text',
      ...(numeric
        ? {
            sum: Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100,
            min: Math.min(...nums),
            max: Math.max(...nums),
            avg: Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100,
          }
        : { distinct: new Set(values.map(String)).size, sample: [...new Set(values.map(String))].slice(0, 5) }),
    };
  });
  return { sheet: t.name, rows: t.totalRows, analysedRows: t.rows.length, columns };
}
