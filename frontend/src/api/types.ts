/** Types mirroring the backend API (see backend/src/common/types.ts). */

export interface TableColumn {
  key: string;
  label: string;
  type?: 'string' | 'number' | 'currency' | 'date' | 'percent' | 'status';
}
export interface TablePayload {
  title: string;
  columns: TableColumn[];
  rows: Record<string, unknown>[];
  totalRows?: number;
}
export interface ChartPayload {
  type: 'bar' | 'line' | 'pie' | 'area';
  title: string;
  xKey: string;
  series: { key: string; label: string }[];
  data: Record<string, unknown>[];
}
export interface DataSourceRef {
  type: 'erp' | 'crm' | 'document' | 'report' | 'system';
  name: string;
  detail?: string;
  asOf: string;
  url?: string;
}
export interface DownloadPayload {
  url: string;
  filename: string;
  format: 'pdf' | 'xlsx';
}
export interface ToolCallInfo {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  error?: string;
}
export interface MessageAttachments {
  tables?: TablePayload[];
  charts?: ChartPayload[];
  sources?: DataSourceRef[];
  downloads?: DownloadPayload[];
  documents?: { id: string; filename: string }[];
  toolCalls?: ToolCallInfo[];
}

export type ChatEvent =
  | { type: 'start'; conversationId: string; userMessageId: string; model: string }
  | { type: 'tool_start'; name: string; args: Record<string, unknown> }
  | { type: 'tool_end'; name: string; ok: boolean; summary?: string; error?: string; durationMs: number }
  | { type: 'attachments'; attachments: MessageAttachments }
  | { type: 'token'; text: string }
  | { type: 'done'; conversationId: string; messageId: string; content: string; attachments: MessageAttachments; model: string; durationMs: number }
  | { type: 'error'; message: string };

export interface ConversationSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  last_message: string | null;
}
export interface StoredMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  attachments: MessageAttachments | null;
  model: string | null;
  created_at: string;
}
export interface ConversationDetail {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: StoredMessage[];
}

export interface StatusResponse {
  status: 'ready' | 'degraded' | 'offline';
  deploymentMode: string;
  model: {
    provider: string;
    reachable: boolean;
    version?: string;
    installedModels?: string[];
    chatModel: { name: string; available: boolean; loaded?: boolean };
    embeddingModel: { name: string; available: boolean };
    error?: string;
  };
  database: { ok: boolean; error?: string };
  client: {
    id: string;
    slug: string;
    name: string;
    timezone: string;
    currency: string;
    domains: string[];
    dataSources: Record<string, { ok: boolean; kind: string; error?: string }>;
    configErrors: string[];
  };
  user: { id: string | null; email?: string; authMethod: string; permissions: string[] };
  tools: { name: string; description: string }[];
  suggestedQuestions: string[];
  checkedAt: string;
}

export interface DocumentRecord {
  id: string;
  filename: string;
  title: string | null;
  mime_type: string;
  size_bytes: number;
  category: string | null;
  tags: string[];
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  page_count: number | null;
  chunk_count: number;
  metadata: Record<string, unknown>;
  created_at: string;
  uploaded_by: string | null;
  duplicate?: boolean;
  warnings?: string[];
}
export interface DocumentSource extends DataSourceRef {
  documentId: string;
  page?: number | null;
  score?: number;
  excerpt: string;
}
export interface DocumentQueryResponse {
  answer: string;
  sources: DocumentSource[];
  retrieval: string;
  warning?: string;
}

export interface ReportType {
  type: string;
  title: string;
  description: string;
  defaultPeriod: string;
}
export interface ReportRecord {
  id: string;
  report_type: string;
  format: 'pdf' | 'xlsx';
  title: string;
  filename: string;
  params: Record<string, unknown>;
  created_at: string;
  downloadUrl: string;
}

export interface PendingAction {
  id: string;
  action_type: string;
  description: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected' | 'executed' | 'failed';
  requested_by: string | null;
  decided_by: string | null;
  decision_note: string | null;
  created_at: string;
  decided_at: string | null;
}
export interface ActivityLog {
  id: string;
  user_id: string | null;
  request_id: string | null;
  action: string;
  tool: string | null;
  input: Record<string, unknown> | null;
  output_summary: string | null;
  status: string;
  duration_ms: number | null;
  created_at: string;
}
