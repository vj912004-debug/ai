import { RequestContext } from '../../common/types';
import { DocumentsAdapter, ExternalDocument } from '../interfaces';

export interface RestDocumentsConfig {
  type: 'rest';
  baseUrl: string;
  listPath: string; // GET -> [{ id, filename, mimeType, title?, category?, updatedAt? }]
  downloadPath: string; // GET, "{id}" placeholder -> file bytes
  headers?: Record<string, string | { env: string }>;
  forwardUserJwt?: boolean;
}

/** Pulls documents from a client's DMS over REST so they can be indexed for RAG. */
export class RestDocumentsAdapter implements DocumentsAdapter {
  constructor(
    private readonly config: RestDocumentsConfig,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  private headers(ctx: RequestContext): Record<string, string> {
    const h: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.config.headers ?? {})) {
      const value = typeof v === 'string' ? v : this.env[v.env];
      if (value) h[k] = value;
    }
    if (this.config.forwardUserJwt && ctx.userJwt) h.Authorization = `Bearer ${ctx.userJwt}`;
    return h;
  }

  private url(path: string): string {
    return this.config.baseUrl.replace(/\/$/, '') + '/' + path.replace(/^\//, '');
  }

  async listDocuments(ctx: RequestContext): Promise<ExternalDocument[]> {
    const res = await fetch(this.url(this.config.listPath), { headers: { ...this.headers(ctx), Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Document list failed: HTTP ${res.status}`);
    const data = (await res.json()) as ExternalDocument[];
    if (!Array.isArray(data)) throw new Error('Document list must return an array');
    return data;
  }

  async fetchDocument(ctx: RequestContext, id: string): Promise<{ filename: string; mimeType: string; content: Buffer }> {
    const res = await fetch(this.url(this.config.downloadPath.replace('{id}', encodeURIComponent(id))), {
      headers: this.headers(ctx),
    });
    if (!res.ok) throw new Error(`Document download failed: HTTP ${res.status}`);
    const disposition = res.headers.get('content-disposition') ?? '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    return {
      filename: match?.[1] ?? `${id}`,
      mimeType: res.headers.get('content-type') ?? 'application/octet-stream',
      content: Buffer.from(await res.arrayBuffer()),
    };
  }
}
