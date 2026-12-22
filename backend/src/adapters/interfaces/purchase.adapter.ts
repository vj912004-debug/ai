import { AdapterResult, ListQuery, RequestContext } from './common';

export interface PurchaseOrderQuery extends ListQuery {
  statuses?: string[];
  supplier?: string;
}

export interface PurchaseAdapter {
  listOrders(ctx: RequestContext, query: PurchaseOrderQuery): Promise<AdapterResult>;
  /** Open quantities on purchase order lines, optionally for specific SKUs. */
  getOpenOrderItems(ctx: RequestContext, skus?: string[]): Promise<AdapterResult>;
}
