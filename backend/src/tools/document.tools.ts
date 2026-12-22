import { PERMISSIONS } from '../auth/permissions';
import { DocumentsService } from '../documents/documents.service';
import { RagService } from '../rag/rag.service';
import { ToolDefinition } from './tool.types';
import { forModel, table } from './tool-helpers';

/** Document tools need services, so they are built by a factory at startup. */
export function buildDocumentTools(rag: RagService, documents: DocumentsService): ToolDefinition[] {
  const searchDocuments: ToolDefinition = {
    name: 'search_documents',
    description:
      'Search the company knowledge base (uploaded SOPs, manuals, policies, contracts, historical records) and return relevant excerpts with sources. Use for procedures, SOPs, policies and anything written in documents.',
    permission: PERMISSIONS.DOCUMENTS_READ,
    examples: ['Find the relevant company SOP', 'what is the procedure for', 'according to the policy'],
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to search for' },
        top_k: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
      },
      required: ['query'],
    },
    async execute(args, tc) {
      const result = await rag.retrieve(tc.ctx, String(args.query), {
        topK: Number(args.top_k ?? 5),
        documentIds: tc.attachmentIds.length ? tc.attachmentIds : undefined,
      });
      const sources = rag.toSources(result.chunks);
      return {
        summary: result.chunks.length
          ? `${result.chunks.length} relevant excerpts from ${new Set(result.chunks.map((c) => c.documentId)).size} documents`
          : 'No relevant documents found',
        data: {
          retrieval: result.mode,
          warning: result.warning,
          instruction: 'Answer only from these excerpts and cite them as [S1], [S2]. If they do not answer the question, say so.',
          excerpts: result.chunks.map((c, i) => ({ label: `S${i + 1}`, document: c.documentTitle, page: c.page ?? null, text: c.content })),
        },
        sources: sources.map(({ excerpt: _e, documentId: _d, page: _p, score: _s, ...ref }) => ref),
      };
    },
  };

  const analyzeDocument: ToolDefinition = {
    name: 'analyze_document',
    description:
      'Read and analyse an uploaded document (the one attached to this message if no id is given): returns its text and, for spreadsheets, exact column statistics.',
    permission: PERMISSIONS.DOCUMENTS_READ,
    parameters: { type: 'object', properties: { document_id: { type: 'string', description: 'Document id; defaults to the attached document' } } },
    async execute(args, tc) {
      const id = (args.document_id as string) || tc.attachmentIds[0];
      if (!id) return { summary: 'No document attached', data: { error: 'Ask the user to attach or upload a document first.' }, sources: [] };
      const { doc, text, tables } = await documents.getContent(tc.ctx, id);
      const { profileTable } = await import('../documents/documents.service');
      const profiles = tables.map((t) => profileTable(t));
      const clean = text.replace(/\[\[page:\d+\]\]/g, '');
      return {
        summary: `Read "${doc.title}" (${clean.length} characters${tables.length ? `, ${tables.length} sheets` : ''})`,
        data: {
          document: { id: doc.id, title: doc.title, filename: doc.filename, pages: doc.page_count },
          spreadsheetProfile: profiles.length ? profiles : undefined,
          text: clean.slice(0, 9000),
          truncated: clean.length > 9000,
        },
        tables: tables.slice(0, 3).map((t) =>
          table(`${doc.title} – ${t.name}`, t.headers.slice(0, 12).map((h) => ({ key: h, label: h })), t.rows.slice(0, 200), t.totalRows),
        ),
        sources: [{ type: 'document', name: doc.title, detail: doc.filename, asOf: new Date(doc.created_at).toISOString() }],
      };
    },
  };

  const analyzeInvoice: ToolDefinition = {
    name: 'analyze_invoice',
    description:
      'Extract and validate invoice details (number, dates, vendor, tax IDs, line items, subtotal, tax, total) from an uploaded invoice document. Defaults to the attached document.',
    permission: PERMISSIONS.DOCUMENTS_READ,
    examples: ['Analyse this invoice', 'extract invoice details'],
    parameters: { type: 'object', properties: { document_id: { type: 'string' } } },
    async execute(args, tc) {
      const id = (args.document_id as string) || tc.attachmentIds[0];
      if (!id) return { summary: 'No invoice attached', data: { error: 'Ask the user to attach the invoice (PDF, image or XML).' }, sources: [] };
      const result = await documents.extractInvoice(tc.ctx, id);
      const d = result.data;
      const failed = result.checks.filter((c) => !c.ok);
      return {
        summary: `Invoice ${d.invoice_number ?? '(no number found)'} – total ${d.total_amount ?? 'not found'} ${d.currency ?? ''}; ${failed.length} validation issue(s)`,
        data: { ...result, instruction: 'Report only the extracted values; null means not found in the document.' },
        tables: [
          table('Invoice details', [
            { key: 'field', label: 'Field' },
            { key: 'value', label: 'Value' },
          ], Object.entries(d)
            .filter(([k]) => k !== 'line_items')
            .map(([field, value]) => ({ field: field.replace(/_/g, ' '), value: value ?? '—' }))),
          ...(d.line_items.length
            ? [table('Line items', [
                { key: 'description', label: 'Description' },
                { key: 'quantity', label: 'Qty', type: 'number' as const },
                { key: 'unit_price', label: 'Unit Price', type: 'currency' as const },
                { key: 'amount', label: 'Amount', type: 'currency' as const },
              ], d.line_items as unknown as Record<string, unknown>[])]
            : []),
          table('Validation checks', [
            { key: 'name', label: 'Check' },
            { key: 'ok', label: 'Passed' },
            { key: 'detail', label: 'Detail' },
          ], result.checks),
        ],
        sources: [{ type: 'document', name: result.document.title, detail: `invoice extraction (${result.method})`, asOf: new Date().toISOString() }],
      };
    },
  };

  const listDocuments: ToolDefinition = {
    name: 'list_documents',
    description: 'List documents in the knowledge base, optionally filtered by title text or category.',
    permission: PERMISSIONS.DOCUMENTS_READ,
    parameters: { type: 'object', properties: { search: { type: 'string' }, category: { type: 'string' } } },
    async execute(args, tc) {
      const docs = await documents.list(tc.ctx, { search: args.search as string | undefined, category: args.category as string | undefined, limit: 100 });
      const rows = docs.map((d) => ({ title: d.title, filename: d.filename, category: d.category, status: d.status, uploaded: String(d.created_at).slice(0, 10) }));
      return {
        summary: `${docs.length} documents`,
        data: forModel(rows),
        tables: [table('Documents', [
          { key: 'title', label: 'Title' },
          { key: 'filename', label: 'File' },
          { key: 'category', label: 'Category' },
          { key: 'status', label: 'Status', type: 'status' },
          { key: 'uploaded', label: 'Uploaded', type: 'date' },
        ], rows)],
        sources: [{ type: 'document', name: 'Knowledge base', asOf: new Date().toISOString() }],
      };
    },
  };

  return [searchDocuments, analyzeDocument, analyzeInvoice, listDocuments];
}
