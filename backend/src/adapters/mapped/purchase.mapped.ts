import { RequestContext } from '../../common/types';
import { Filter } from '../datasources/datasource.interface';
import { AdapterResult, PurchaseAdapter, PurchaseOrderQuery } from '../interfaces';
import { MappedAdapterBase, n, rangeFilters, s } from './base';

export class MappedPurchaseAdapter extends MappedAdapterBase implements PurchaseAdapter {
  async listOrders(ctx: RequestContext, q: PurchaseOrderQuery): Promise<AdapterResult> {
    const filters: Filter[] = [...rangeFilters('order_date', q.from, q.to)];
    if (q.statuses?.length) filters.push({ field: 'status', op: 'in', value: q.statuses });
    if (q.supplier) filters.push({ field: 'supplier', op: 'ilike', value: q.supplier });
    if (q.search) filters.push({ field: 'po_no', op: 'ilike', value: q.search });
    const limit = q.limit ?? 100;
    const rows = await this.ds.query(ctx, 'purchase_orders', {
      filters,
      orderBy: [{ field: 'order_date', direction: 'desc' }],
      limit,
    });
    return this.result('purchase_orders', rows, limit);
  }

  async getOpenOrderItems(ctx: RequestContext, skus?: string[]): Promise<AdapterResult> {
    if (!this.ds.supports('purchase_order_items')) {
      return { rows: [], source: 'purchase_order_items (not configured)', asOf: new Date().toISOString() };
    }
    const openPos = await this.ds.query(ctx, 'purchase_orders', {
      filters: [{ field: 'status', op: 'in', value: ['open', 'partially_received'] }],
      fields: ['po_no', 'supplier', 'expected_date', 'status'],
      limit: 5000,
    });
    const poByNo = new Map(openPos.map((p) => [s(p.po_no), p]));
    if (!poByNo.size) return this.result('purchase_order_items', []);
    const filters: Filter[] = [{ field: 'po_no', op: 'in', value: [...poByNo.keys()] }];
    if (skus?.length) filters.push({ field: 'sku', op: 'in', value: skus });
    const items = await this.ds.query(ctx, 'purchase_order_items', { filters, limit: 5000 });
    const rows = items
      .map((i) => {
        const po = poByNo.get(s(i.po_no));
        return {
          ...i,
          open_quantity: Math.max(0, n(i.quantity) - n(i.received_quantity)),
          supplier: po?.supplier ?? null,
          expected_date: po?.expected_date ?? null,
        };
      })
      .filter((i) => i.open_quantity > 0);
    return { rows, source: this.sourceOf('purchase_orders', 'purchase_order_items'), asOf: new Date().toISOString() };
  }
}
