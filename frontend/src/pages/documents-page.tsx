import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Loader2, RefreshCw, Search, Send, Trash2, Upload } from 'lucide-react';
import { api, downloadFile } from '@/api/client';
import type { DocumentQueryResponse, DocumentRecord } from '@/api/types';
import { Page } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Markdown } from '@/components/chat/markdown';
import { ACCEPTED_FILES } from '@/components/chat/composer';
import { useHasPermission } from '@/hooks/use-status';
import { formatBytes, formatDate } from '@/lib/format';

const STATUS_TONE = { ready: 'success', processing: 'warning', failed: 'destructive' } as const;

export function DocumentsPage() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [tags, setTags] = useState('');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<DocumentQueryResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canWrite = useHasPermission('ai.documents.write');

  const docs = useQuery({ queryKey: ['documents', search], queryFn: () => api.documents(search || undefined) });

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const out: DocumentRecord[] = [];
      for (const f of files) out.push(await api.uploadDocument(f, { category: category || undefined, tags: tags || undefined }));
      return out;
    },
    onSuccess: (out) => {
      const failed = out.filter((d) => d.status === 'failed');
      const dup = out.filter((d) => d.duplicate);
      const warn = out.flatMap((d) => d.warnings ?? []);
      setNotice(
        [
          `${out.length - failed.length} file(s) indexed.`,
          dup.length ? `${dup.length} already existed.` : '',
          failed.length ? `${failed.length} failed: ${failed.map((d) => `${d.filename} (${d.error})`).join(', ')}` : '',
          warn.length ? warn.join(' ') : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
      void qc.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: (err) => setNotice((err as Error).message),
  });

  const remove = useMutation({ mutationFn: api.deleteDocument, onSuccess: () => qc.invalidateQueries({ queryKey: ['documents'] }) });
  const reindex = useMutation({ mutationFn: api.reindexDocument, onSuccess: () => qc.invalidateQueries({ queryKey: ['documents'] }) });
  const query = useMutation({ mutationFn: (q: string) => api.queryDocuments(q), onSuccess: setResult });

  return (
    <Page title="Documents" description="Upload PDFs, Excel/CSV sheets, XML, invoices, SOPs or scanned images. They are indexed locally and used to answer questions, with citations.">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ask your documents</CardTitle>
          <CardDescription>Answers use only the uploaded documents and cite the sources as [S1], [S2]…</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (question.trim()) query.mutate(question.trim());
            }}
          >
            <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. What is the inspection procedure for incoming material?" aria-label="Question" />
            <Button type="submit" disabled={query.isPending || !question.trim()}>
              {query.isPending ? <Loader2 className="animate-spin" /> : <Send />} Ask
            </Button>
          </form>
          {query.error && <p className="text-sm text-destructive">{(query.error as Error).message}</p>}
          {result && (
            <div className="space-y-3 rounded-lg border bg-muted/20 p-4" data-testid="doc-answer">
              <Markdown content={result.answer} />
              {result.warning && <p className="text-xs text-warning">{result.warning}</p>}
              {result.sources.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">Sources ({result.retrieval} search)</div>
                  {result.sources.map((s) => (
                    <details key={`${s.documentId}-${s.name}`} className="rounded-md border bg-card px-3 py-2 text-xs">
                      <summary className="cursor-pointer font-medium">
                        {s.name} <span className="font-normal text-muted-foreground">· {s.detail}</span>
                      </summary>
                      <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{s.excerpt}</p>
                    </details>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Upload</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="doc-category">Category (optional)</Label>
                <Input id="doc-category" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="sop, invoice, contract…" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="doc-tags">Tags (comma separated)</Label>
                <Input id="doc-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="quality, iso9001" />
              </div>
            </div>
            <div
              className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center text-sm text-muted-foreground"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files.length) upload.mutate(Array.from(e.dataTransfer.files));
              }}
            >
              <Upload className="h-6 w-6" />
              Drag files here or
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                accept={ACCEPTED_FILES}
                onChange={(e) => {
                  if (e.target.files?.length) upload.mutate(Array.from(e.target.files));
                  e.target.value = '';
                }}
              />
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={upload.isPending}>
                {upload.isPending ? <Loader2 className="animate-spin" /> : <Upload />} Choose files
              </Button>
              <span className="text-xs">PDF, XLSX, XLS, CSV, XML, TXT, MD, JSON, PNG, JPG, TIFF</span>
            </div>
            {notice && <p className="text-sm text-muted-foreground" role="status">{notice}</p>}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">Library</CardTitle>
          <div className="relative w-48">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="h-8 pl-8 text-xs" aria-label="Search documents" />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {docs.isLoading && <p className="px-5 pb-5 text-sm text-muted-foreground">Loading…</p>}
          {docs.error && <p className="px-5 pb-5 text-sm text-destructive">{(docs.error as Error).message}</p>}
          {docs.data?.length === 0 && <p className="px-5 pb-5 text-sm text-muted-foreground">No documents yet.</p>}
          <ul className="divide-y" data-testid="document-list">
            {docs.data?.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{d.title || d.filename}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {d.filename} · {formatBytes(d.size_bytes)}
                    {d.page_count ? ` · ${d.page_count} pages` : ''} · {d.chunk_count} chunks · {formatDate(d.created_at, true)}
                  </div>
                  {d.error && <div className="text-xs text-destructive">{d.error}</div>}
                </div>
                <div className="flex items-center gap-1">
                  {d.category && <Badge variant="secondary">{d.category}</Badge>}
                  <Badge variant={STATUS_TONE[d.status]}>{d.status}</Badge>
                  <Button variant="ghost" size="icon" onClick={() => void downloadFile(`/api/ai/documents/${d.id}/download`, d.filename)} aria-label={`Download ${d.filename}`}>
                    <Download />
                  </Button>
                  {canWrite && (
                    <>
                      <Button variant="ghost" size="icon" onClick={() => reindex.mutate(d.id)} disabled={reindex.isPending} aria-label={`Re-index ${d.filename}`} title="Re-index">
                        <RefreshCw />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => window.confirm(`Delete ${d.filename}?`) && remove.mutate(d.id)}
                        aria-label={`Delete ${d.filename}`}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </Page>
  );
}
