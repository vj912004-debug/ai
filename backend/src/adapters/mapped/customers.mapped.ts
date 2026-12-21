import { RequestContext } from '../../common/types';
import { Filter } from '../datasources/datasource.interface';
import { AdapterResult, CustomersAdapter } from '../interfaces';
import { MappedAdapterBase, s } from './base';

export class MappedCustomersAdapter extends MappedAdapterBase implements CustomersAdapter {
  async search(ctx: RequestContext, query: string, limit = 50): Promise<AdapterResult> {
    let rows = await this.ds.query(ctx, 'customers', {
      filters: query ? [{ field: 'name', op: 'ilike', value: query }] : [],
      orderBy: [{ field: 'name' }],
      limit,
    });
    if (!rows.length && query) {
      rows = await this.ds.query(ctx, 'customers', { filters: [{ field: 'code', op: 'ilike', value: query }], limit });
    }
    return this.result('customers', rows, limit);
  }

  async getPurchaseHistory(ctx: RequestContext, customer: string, limit = 100): Promise<AdapterResult> {
    // Resolve the customer first so we can match on id when available.
    const found = this.ds.supports('customers') ? (await this.search(ctx, customer, 5)).rows : [];
    const filters: Filter[] =
      found.length === 1 && found[0].id !== null && found[0].id !== undefined
        ? [{ field: 'customer_id', op: 'eq', value: found[0].id }]
        : [{ field: 'customer_name', op: 'ilike', value: customer }];
    const rows = await this.ds.query(ctx, 'sales_orders', {
      filters,
      orderBy: [{ field: 'order_date', direction: 'desc' }],
      limit,
    });
    return {
      rows,
      source: this.ds.supports('customers') ? this.sourceOf('customers', 'sales_orders') : this.sourceOf('sales_orders'),
      asOf: new Date().toISOString(),
      truncated: rows.length >= limit,
      meta: found.length === 1 ? { customer: { id: found[0].id, name: s(found[0].name) } } : undefined,
    };
  }

  async listFollowUps(ctx: RequestContext, q: { statuses?: string[]; dueBy?: string; limit?: number }): Promise<AdapterResult> {
    const filters: Filter[] = [];
    if (q.statuses?.length) filters.push({ field: 'status', op: 'in', value: q.statuses });
    if (q.dueBy) filters.push({ field: 'due_date', op: 'lte', value: q.dueBy });
    const limit = q.limit ?? 100;
    const rows = await this.ds.query(ctx, 'follow_ups', {
      filters,
      orderBy: [{ field: 'due_date', direction: 'asc' }],
      limit,
    });
    return this.result('follow_ups', rows, limit);
  }
}
