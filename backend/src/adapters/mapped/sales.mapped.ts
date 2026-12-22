import { RequestContext } from '../../common/types';
import { DateRange } from '../../common/dates';
import { Filter } from '../datasources/datasource.interface';
import { AdapterResult, LeadQuery, SalesAdapter, SalesGroupBy, SalesOrderQuery, SalesTotalsRow } from '../interfaces';
import { MappedAdapterBase, n, rangeFilters, s } from './base';

export class MappedSalesAdapter extends MappedAdapterBase implements SalesAdapter {
  async listOrders(ctx: RequestContext, q: SalesOrderQuery): Promise<AdapterResult> {
    const filters: Filter[] = [...rangeFilters('order_date', q.from, q.to)];
    if (q.statuses?.length) filters.push({ field: 'status', op: 'in', value: q.statuses });
    if (q.customer) filters.push({ field: 'customer_name', op: 'ilike', value: q.customer });
    const limit = q.limit ?? 100;
    const rows = await this.ds.query(ctx, 'sales_orders', {
      filters,
      orderBy: [{ field: 'order_date', direction: 'desc' }],
      limit,
    });
    return this.result('sales_orders', rows, limit);
  }

  async getTotals(ctx: RequestContext, range: DateRange, groupBy: SalesGroupBy): Promise<AdapterResult<SalesTotalsRow>> {
    const field = groupBy === 'customer' ? 'customer_name' : groupBy === 'status' ? 'status' : 'order_date';
    const filters: Filter[] = [...rangeFilters('order_date', range.from, range.to)];
    if (groupBy !== 'status') filters.push({ field: 'status', op: 'nin', value: ['cancelled'] });
    const agg = await this.ds.aggregate(ctx, 'sales_orders', {
      filters,
      groupBy: [field],
      metrics: [
        { fn: 'count', as: 'orders' },
        { fn: 'sum', field: 'total_amount', as: 'amount' },
      ],
      limit: 5000,
    });
    const buckets = new Map<string, SalesTotalsRow>();
    for (const r of agg) {
      let key = s(r[field]);
      if (groupBy === 'month') key = key.slice(0, 7);
      if (groupBy === 'day') key = key.slice(0, 10);
      const b = buckets.get(key) ?? { key, orders: 0, amount: 0 };
      b.orders += n(r.orders);
      b.amount += n(r.amount);
      buckets.set(key, b);
    }
    let rows = [...buckets.values()];
    rows = groupBy === 'day' || groupBy === 'month' ? rows.sort((a, b) => a.key.localeCompare(b.key)) : rows.sort((a, b) => b.amount - a.amount);
    return this.result('sales_orders', rows);
  }

  async listOpportunities(ctx: RequestContext, q: { stages?: string[]; limit?: number }): Promise<AdapterResult> {
    const filters: Filter[] = [];
    if (q.stages?.length) filters.push({ field: 'stage', op: 'in', value: q.stages });
    const limit = q.limit ?? 500;
    const rows = await this.ds.query(ctx, 'opportunities', {
      filters,
      orderBy: [{ field: 'expected_close', direction: 'asc' }],
      limit,
    });
    return this.result('opportunities', rows, limit);
  }

  async listLeads(ctx: RequestContext, q: LeadQuery): Promise<AdapterResult> {
    const filters: Filter[] = [...rangeFilters('created_at', q.from, q.to)];
    if (q.statuses?.length) filters.push({ field: 'status', op: 'in', value: q.statuses });
    if (q.followUpDueBy) filters.push({ field: 'next_follow_up', op: 'lte', value: q.followUpDueBy });
    if (q.search) filters.push({ field: 'company', op: 'ilike', value: q.search });
    const limit = q.limit ?? 100;
    const rows = await this.ds.query(ctx, 'leads', {
      filters,
      orderBy: [{ field: q.followUpDueBy ? 'next_follow_up' : 'created_at', direction: q.followUpDueBy ? 'asc' : 'desc' }],
      limit,
    });
    return this.result('leads', rows, limit);
  }
}
