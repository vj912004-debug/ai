import { RequestContext, Row } from './common';

export interface ClientReportDefinition {
  id: string;
  name: string;
  description?: string;
}

/** Exposes reports that already exist in the client's ERP (optional). */
export interface ReportsAdapter {
  listReports(ctx: RequestContext): Promise<ClientReportDefinition[]>;
  runReport(ctx: RequestContext, id: string, params: Record<string, unknown>): Promise<{ columns: string[]; rows: Row[]; source: string }>;
}
