import { RequestContext } from './common';

export interface ExternalDocument {
  id: string;
  filename: string;
  mimeType: string;
  title?: string;
  category?: string;
  updatedAt?: string;
}

/** Pulls documents from a client's DMS / ERP attachments for ingestion into the knowledge base. */
export interface DocumentsAdapter {
  listDocuments(ctx: RequestContext): Promise<ExternalDocument[]>;
  fetchDocument(ctx: RequestContext, id: string): Promise<{ filename: string; mimeType: string; content: Buffer }>;
}
