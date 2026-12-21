import { RequestContext } from '../../common/types';
import { Filter } from '../datasources/datasource.interface';
import { AdapterResult, InventoryAdapter, InventoryQuery } from '../interfaces';
import { MappedAdapterBase, n, round } from './base';

export class MappedInventoryAdapter extends MappedAdapterBase implements InventoryAdapter {
  async searchItems(ctx: RequestContext, q: InventoryQuery): Promise<AdapterResult> {
    const filters: Filter[] = [];
    if (q.search) filters.push({ field: 'name', op: 'ilike', value: q.search });
    if (q.category) filters.push({ field: 'category', op: 'ilike', value: q.category });
    const limit = q.limit ?? 100;
    let rows = await this.ds.query(ctx, 'inventory_items', { filters, orderBy: [{ field: 'name' }], limit });
    if (!rows.length && q.search) {
      rows = await this.ds.query(ctx, 'inventory_items', {
        filters: [{ field: 'sku', op: 'ilike', value: q.search }],
        orderBy: [{ field: 'name' }],
        limit,
      });
    }
    return this.result('inventory_items', rows, limit);
  }

  async getLowStock(ctx: RequestContext, limit = 200): Promise<AdapterResult> {
    const rows = await this.ds.query(ctx, 'inventory_items', {
      fieldComparisons: [{ left: 'quantity', op: 'lte', right: 'reorder_level' }],
      orderBy: [{ field: 'quantity', direction: 'asc' }],
      limit,
    });
    const enriched = rows
      .map((r) => {
        const qty = n(r.quantity);
        const reorder = n(r.reorder_level);
        const shortage = Math.max(0, reorder - qty);
        return {
          ...r,
          shortage_qty: shortage,
          stock_cover_pct: reorder > 0 ? round((qty / reorder) * 100, 1) : null,
          severity: qty <= 0 ? 'critical' : qty < reorder * 0.5 ? 'high' : 'medium',
        };
      })
      .sort((a, b) => (a.stock_cover_pct ?? 0) - (b.stock_cover_pct ?? 0));
    return this.result('inventory_items', enriched, limit);
  }
}
