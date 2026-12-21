import { AdapterResult, ListQuery, RequestContext } from './common';

export interface InventoryQuery extends ListQuery {
  category?: string;
}

export interface InventoryAdapter {
  searchItems(ctx: RequestContext, query: InventoryQuery): Promise<AdapterResult>;
  /** Items at or below their reorder level. */
  getLowStock(ctx: RequestContext, limit?: number): Promise<AdapterResult>;
}
