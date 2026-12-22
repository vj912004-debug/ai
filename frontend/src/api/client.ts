import { useSettings } from '@/stores/settings';
import { readSse } from './sse';
import type {
  ActivityLog,
  ChatEvent,
  ConversationDetail,
  ConversationSummary,
  DocumentQueryResponse,
  DocumentRecord,
  PendingAction,
  ReportRecord,
  ReportType,
  StatusResponse,
} from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: unknown,
  ) {
    super(message);
  }
}

export function apiBase(): string {
  const configured = useSettings.getState().apiBaseUrl || import.meta.env.VITE_API_BASE_URL || '';
  return configured.replace(/\/+$/, '');
}

/** Absolute URL for an API path ("/api/..."). */
export function apiUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${apiBase()}${path.startsWith('/') ? path : `/${path}`}`;
}

export function authHeaders(): Record<string, string> {
  const s = useSettings.getState();
  const headers: Record<string, string> = {};
  const useKey = s.authMode === 'apiKey' || (s.authMode === 'auto' && s.apiKey && !s.accessToken);
  if (useKey && s.apiKey) headers['x-api-key'] = s.apiKey;
  if (s.accessToken && s.authMode !== 'apiKey') headers.Authorization = `Bearer ${s.accessToken}`;
  if (s.clientId) headers['x-client-id'] = s.clientId;
  return headers;
}

async function parseError(res: Response): Promise<ApiError> {
  let body: unknown;
  let message = `${res.status} ${res.statusText}`;
  try {
    body = await res.json();
    const m = (body as { message?: string | string[] })?.message;
    if (m) message = Array.isArray(m) ? m.join(', ') : m;
  } catch {
    /* not JSON */
  }
  return new ApiError(message, res.status, body);
}

export async function request<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(apiUrl(path), {
    ...rest,
    headers: {
      Accept: 'application/json',
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...authHeaders(),
      ...(headers as Record<string, string>),
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** POST /api/ai/chat/stream and dispatch each SSE event. */
export async function streamChat(
  input: { message: string; conversationId?: string; attachmentIds?: string[] },
  onEvent: (e: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(apiUrl('/api/ai/chat/stream'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...authHeaders() },
    body: JSON.stringify(input),
    signal,
  });
  if (!res.ok) throw await parseError(res);
  if (!res.body) throw new ApiError('Streaming is not supported by this browser', 0);
  await readSse(res.body, (msg) => {
    try {
      onEvent(JSON.parse(msg.data) as ChatEvent);
    } catch {
      /* ignore malformed event */
    }
  });
}

/** Download a protected file (with auth headers) and save it via a temporary object URL. */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const res = await fetch(apiUrl(path), { headers: authHeaders() });
  if (!res.ok) throw await parseError(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const api = {
  status: () => request<StatusResponse>('/api/ai/status'),
  health: () => request<{ status: string; time: string }>('/api/health'),

  conversations: (search?: string) =>
    request<ConversationSummary[]>(`/api/ai/conversations${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  conversation: (id: string) => request<ConversationDetail>(`/api/ai/conversations/${id}`),
  renameConversation: (id: string, title: string) => request(`/api/ai/conversations/${id}`, { method: 'PATCH', json: { title } }),
  deleteConversation: (id: string) => request(`/api/ai/conversations/${id}`, { method: 'DELETE' }),

  documents: (search?: string) => request<DocumentRecord[]>(`/api/ai/documents${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  uploadDocument: async (file: File, meta: { title?: string; category?: string; tags?: string } = {}) => {
    const form = new FormData();
    form.append('file', file);
    if (meta.title) form.append('title', meta.title);
    if (meta.category) form.append('category', meta.category);
    if (meta.tags) form.append('tags', meta.tags);
    return request<DocumentRecord>('/api/ai/documents', { method: 'POST', body: form });
  },
  queryDocuments: (question: string, documentIds?: string[]) =>
    request<DocumentQueryResponse>('/api/ai/documents/query', { method: 'POST', json: { question, documentIds } }),
  deleteDocument: (id: string) => request(`/api/ai/documents/${id}`, { method: 'DELETE' }),
  reindexDocument: (id: string) => request<DocumentRecord>(`/api/ai/documents/${id}/reindex`, { method: 'POST' }),
  extractInvoice: (id: string) => request<Record<string, unknown>>(`/api/ai/documents/${id}/extract-invoice`, { method: 'POST' }),

  reportTypes: () => request<ReportType[]>('/api/ai/reports/types'),
  reports: () => request<ReportRecord[]>('/api/ai/reports'),
  generateReport: (input: { type: string; format: 'pdf' | 'xlsx'; period?: string; from?: string; to?: string; includeAiSummary?: boolean }) =>
    request<ReportRecord>('/api/ai/reports', { method: 'POST', json: input }),

  actions: (status?: string) => request<PendingAction[]>(`/api/ai/actions${status ? `?status=${status}` : ''}`),
  approveAction: (id: string, note?: string) => request<PendingAction>(`/api/ai/actions/${id}/approve`, { method: 'POST', json: { note } }),
  rejectAction: (id: string, note?: string) => request<PendingAction>(`/api/ai/actions/${id}/reject`, { method: 'POST', json: { note } }),

  activity: (limit = 100) => request<ActivityLog[]>(`/api/ai/activity?limit=${limit}`),
};
