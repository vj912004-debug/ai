import { RequestContext } from '../../common/types';
import { daysBetween } from '../../common/dates';
import { Filter } from '../datasources/datasource.interface';
import { AccountsAdapter, AdapterResult, InvoiceQuery, OutstandingRow } from '../interfaces';
import { MappedAdapterBase, n, rangeFilters, round, s } from './base';

export class MappedAccountsAdapter extends MappedAdapterBase implements AccountsAdapter {
  async listInvoices(ctx: RequestContext, q: InvoiceQuery): Promise<AdapterResult> {
    const filters: Filter[] = [...rangeFilters('invoice_date', q.from, q.to)];
    if (q.statuses?.length) filters.push({ field: 'status', op: 'in', value: q.statuses });
    if (q.customer) filters.push({ field: 'customer_name', op: 'ilike', value: q.customer });
    const limit = q.limit ?? 100;
    const rows = await this.ds.query(ctx, 'invoices', {
      filters,
      orderBy: [{ field: 'invoice_date', direction: 'desc' }],
      limit,
    });
    return this.result('invoices', rows.map((r) => ({ ...r, balance: round(n(r.amount) - n(r.paid_amount)) })), limit);
  }

  async getOutstanding(ctx: RequestContext, asOf: string, customer?: string): Promise<AdapterResult<OutstandingRow>> {
    const filters: Filter[] = [{ field: 'status', op: 'in', value: ['unpaid', 'partially_paid'] }];
    if (customer) filters.push({ field: 'customer_name', op: 'ilike', value: customer });
    const invoices = await this.ds.query(ctx, 'invoices', { filters, limit: 5000 });
    const map = new Map<string, OutstandingRow>();
    for (const inv of invoices) {
      const balance = n(inv.amount) - n(inv.paid_amount);
      if (balance <= 0) continue;
      const name = s(inv.customer_name) || 'Unknown customer';
      const row = map.get(name) ?? {
        customer_name: name,
        invoices: 0,
        outstanding: 0,
        overdue: 0,
        oldest_due_date: null,
        max_days_overdue: 0,
      };
      row.invoices += 1;
      row.outstanding = round(row.outstanding + balance);
      const due = s(inv.due_date).slice(0, 10);
      if (due && due < asOf) {
        row.overdue = round(row.overdue + balance);
        row.max_days_overdue = Math.max(row.max_days_overdue, daysBetween(due, asOf));
      }
      if (due && (!row.oldest_due_date || due < row.oldest_due_date)) row.oldest_due_date = due;
      map.set(name, row);
    }
    const rows = [...map.values()].sort((a, b) => b.outstanding - a.outstanding);
    return this.result('invoices', rows);
  }
}
