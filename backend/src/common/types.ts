/** Shared types used across modules. */

export type Permission = string;

/** Identity + tenant context attached to every authenticated request. */
export interface RequestContext {
  requestId: string;
  clientId: string;
  clientSlug: string;
  clientName: string;
  userId: string | null;
  userEmail?: string;
  /** Raw end-user JWT, forwarded to client data sources so their RLS applies. */
  userJwt?: string;
  /** Verified JWT claims of the end user (if any). */
  userClaims?: Record<string, unknown>;
  permissions: Set<Permission>;
  authMethod: 'dev' | 'jwt' | 'api_key';
  apiKeyId?: string;
}

export interface DataSourceRef {
  type: 'erp' | 'crm' | 'document' | 'report' | 'system';
  name: string;
  detail?: string;
  asOf: string;
  url?: string;
}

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

export interface DownloadPayload {
  url: string;
  filename: string;
  format: 'pdf' | 'xlsx';
}

/** Rich attachments stored with assistant messages and rendered by the UI. */
export interface MessageAttachments {
  tables?: TablePayload[];
  charts?: ChartPayload[];
  sources?: DataSourceRef[];
  downloads?: DownloadPayload[];
  documents?: { id: string; filename: string }[];
  toolCalls?: { name: string; args: Record<string, unknown>; ok: boolean; durationMs: number; error?: string }[];
}
