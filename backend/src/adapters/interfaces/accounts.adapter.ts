import { AdapterResult, ListQuery, RequestContext, Row } from './common';

export interface InvoiceQuery extends ListQuery {
  statuses?: string[];
  customer?: string;
}

export interface OutstandingRow extends Row {
  customer_name: string;
  invoices: number;
  outstanding: number;
  overdue: number;
  oldest_due_date: string | null;
  max_days_overdue: number;
}

export interface AccountsAdapter {
  listInvoices(ctx: RequestContext, query: InvoiceQuery): Promise<AdapterResult>;
  /** Outstanding receivables grouped by customer. */
  getOutstanding(ctx: RequestContext, asOf: string, customer?: string): Promise<AdapterResult<OutstandingRow>>;
}
