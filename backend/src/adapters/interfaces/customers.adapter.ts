import { AdapterResult, RequestContext } from './common';

export interface CustomersAdapter {
  search(ctx: RequestContext, query: string, limit?: number): Promise<AdapterResult>;
  /** Sales orders of one customer, newest first. `customer` matches id, code or name. */
  getPurchaseHistory(ctx: RequestContext, customer: string, limit?: number): Promise<AdapterResult>;
  listFollowUps(ctx: RequestContext, query: { statuses?: string[]; dueBy?: string; limit?: number }): Promise<AdapterResult>;
}
