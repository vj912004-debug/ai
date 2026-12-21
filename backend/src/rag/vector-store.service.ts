import { Injectable } from '@nestjs/common';
import { DatabaseService, TenantQuery } from '../database/database.service';
import { toVectorLiteral } from '../embeddings/embeddings.service';
import { Chunk } from './chunker';

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  filename: string;
  chunkIndex: number;
  content: string;
  page?: number;
  score: number;
  matchType: 'vector' | 'keyword';
}

/** pgvector-backed chunk storage + hybrid (vector + full-text) retrieval. */
@Injectable()
export class VectorStoreService {
  constructor(private readonly db: DatabaseService) {}

  async insertChunks(q: TenantQuery, clientId: string, documentId: string, chunks: Chunk[], embeddings: (number[] | null)[]): Promise<void> {
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      const e = embeddings[i];
      await q.query(
        `INSERT INTO ai_document_chunks (document_id, client_id, chunk_index, content, embedding, metadata)
         VALUES ($1, $2, $3, $4, $5::vector, $6)`,
        [documentId, clientId, c.index, c.content, e ? toVectorLiteral(e) : null, JSON.stringify(c.metadata)],
      );
    }
  }

  async search(
    clientId: string,
    query: { embedding?: number[] | null; text: string; topK: number; documentIds?: string[]; minScore?: number },
  ): Promise<RetrievedChunk[]> {
    return this.db.withTenant(clientId, async (q) => {
      const docFilter = query.documentIds?.length ? 'AND c.document_id = ANY($3::uuid[])' : '';
      const results: RetrievedChunk[] = [];

      if (query.embedding) {
        const params: unknown[] = [clientId, toVectorLiteral(query.embedding)];
        if (query.documentIds?.length) params.push(query.documentIds);
        params.push(query.topK);
        const rows = await q.query<Record<string, unknown>>(
          `SELECT c.id, c.document_id, c.chunk_index, c.content, c.metadata, d.title, d.filename,
                  1 - (c.embedding <=> $2::vector) AS score
           FROM ai_document_chunks c JOIN ai_documents d ON d.id = c.document_id
           WHERE c.client_id = $1 AND c.embedding IS NOT NULL AND d.status = 'ready' ${docFilter}
           ORDER BY c.embedding <=> $2::vector
           LIMIT $${params.length}`,
          params,
        );
        for (const r of rows) {
          const score = Number(r.score);
          if (query.minScore !== undefined && score < query.minScore) continue;
          results.push(this.map(r, score, 'vector'));
        }
      }

      // Keyword search complements vectors (exact codes, invoice numbers, SKUs)
      // and is the fallback when the embedding model is unavailable.
      const terms = query.text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
        .split(/\s+/)
        .filter((t) => t.length > 2)
        .slice(0, 12);
      if (terms.length) {
        const params: unknown[] = [clientId, terms.join(' | ')];
        if (query.documentIds?.length) params.push(query.documentIds);
        params.push(query.topK);
        const rows = await q.query<Record<string, unknown>>(
          `SELECT c.id, c.document_id, c.chunk_index, c.content, c.metadata, d.title, d.filename,
                  ts_rank(c.tsv, to_tsquery('simple', $2)) AS score
           FROM ai_document_chunks c JOIN ai_documents d ON d.id = c.document_id
           WHERE c.client_id = $1 AND d.status = 'ready' AND c.tsv @@ to_tsquery('simple', $2) ${docFilter}
           ORDER BY score DESC
           LIMIT $${params.length}`,
          params,
        );
        const seen = new Set(results.map((r) => r.chunkId));
        for (const r of rows) {
          if (seen.has(String(r.id))) continue;
          // Normalise ts_rank (≈0-1) into a comparable band below strong vector hits.
          results.push(this.map(r, Math.min(0.99, 0.4 + Number(r.score)), 'keyword'));
        }
      }
      return results.sort((a, b) => b.score - a.score).slice(0, query.topK);
    });
  }

  private map(r: Record<string, unknown>, score: number, matchType: 'vector' | 'keyword'): RetrievedChunk {
    const meta = (r.metadata ?? {}) as { page?: number };
    return {
      chunkId: String(r.id),
      documentId: String(r.document_id),
      documentTitle: String(r.title),
      filename: String(r.filename),
      chunkIndex: Number(r.chunk_index),
      content: String(r.content),
      page: meta.page,
      score: Math.round(score * 1000) / 1000,
      matchType,
    };
  }

  async hasDocuments(clientId: string): Promise<boolean> {
    const row = await this.db.withTenant(clientId, (q) =>
      q.one<{ exists: boolean }>(`SELECT EXISTS (SELECT 1 FROM ai_documents WHERE client_id = $1 AND status = 'ready') AS exists`, [clientId]),
    );
    return Boolean(row?.exists);
  }
}
