import { AdapterResult, DateRange, ListQuery, RequestContext, Row } from './common';

export interface SalesOrderQuery extends ListQuery {
  statuses?: string[];
  customer?: string;
}

export type SalesGroupBy = 'day' | 'month' | 'customer' | 'status';

export interface SalesTotalsRow extends Row {
  key: string;
  orders: number;
  amount: number;
}

export interface LeadQuery extends ListQuery {
  statuses?: string[];
  followUpDueBy?: string;
}

export interface SalesAdapter {
  listOrders(ctx: RequestContext, query: SalesOrderQuery): Promise<AdapterResult>;
  getTotals(ctx: RequestContext, range: DateRange, groupBy: SalesGroupBy): Promise<AdapterResult<SalesTotalsRow>>;
  listOpportunities(ctx: RequestContext, query: { stages?: string[]; limit?: number }): Promise<AdapterResult>;
  listLeads(ctx: RequestContext, query: LeadQuery): Promise<AdapterResult>;
}
