import { MemoryDataSource } from '../datasources/memory.datasource';
import { MappedAccountsAdapter } from './accounts.mapped';
import { MappedInventoryAdapter } from './inventory.mapped';
import { MappedProductionAdapter } from './production.mapped';
import { RequestContext } from '../../common/types';

const ctx = { clientId: 'c', permissions: new Set(['*']) } as unknown as RequestContext;

const ds = new MemoryDataSource('test', {
  production_jobs: [
    { id: 1, job_no: 'J1', engineer: 'Ravi', machine: 'M1', status: 'completed', quantity: 100, completed_quantity: 100, start_date: '2026-03-01', due_date: '2026-03-05', completed_at: '2026-03-04' },
    { id: 2, job_no: 'J2', engineer: 'Ravi', machine: 'M2', status: 'in_progress', quantity: 50, completed_quantity: 20, start_date: '2026-03-02', due_date: '2026-03-08', completed_at: null },
    { id: 3, job_no: 'J3', engineer: 'Anita', machine: 'M1', status: 'completed', quantity: 80, completed_quantity: 80, start_date: '2026-03-03', due_date: '2026-03-04', completed_at: '2026-03-06' },
    { id: 4, job_no: 'J4', engineer: 'Anita', machine: 'M2', status: 'pending', quantity: 30, completed_quantity: 0, start_date: '2026-03-09', due_date: '2026-03-20', completed_at: null },
  ],
  inventory_items: [
    { sku: 'A', name: 'Bar', quantity: 0, reorder_level: 10 },
    { sku: 'B', name: 'Sheet', quantity: 4, reorder_level: 10 },
    { sku: 'C', name: 'Bolt', quantity: 100, reorder_level: 10 },
  ],
  invoices: [
    { invoice_no: 'I1', customer_name: 'Apex', amount: 1000, paid_amount: 0, status: 'unpaid', due_date: '2026-03-01' },
    { invoice_no: 'I2', customer_name: 'Apex', amount: 500, paid_amount: 200, status: 'partially_paid', due_date: '2026-04-01' },
    { invoice_no: 'I3', customer_name: 'Bharat', amount: 700, paid_amount: 700, status: 'paid', due_date: '2026-02-01' },
  ],
});

describe('mapped domain adapters', () => {
  it('finds delayed jobs with days delayed', async () => {
    const res = await new MappedProductionAdapter(ds).getDelayedJobs(ctx, '2026-03-10');
    expect(res.rows.map((r) => r.job_no)).toEqual(['J2']);
    expect(res.rows[0]).toMatchObject({ days_delayed: 2, pending_quantity: 30 });
  });

  it('summarises production and on-time rate', async () => {
    const res = await new MappedProductionAdapter(ds).getSummary(ctx, { from: '2026-03-01', to: '2026-03-10', label: '' }, '2026-03-10');
    expect(res.rows[0]).toMatchObject({ jobsCompleted: 2, unitsCompleted: 180, openJobs: 2, delayedJobs: 1, onTimeCompletionRate: 50 });
  });

  it('computes engineer performance', async () => {
    const res = await new MappedProductionAdapter(ds).getEngineerPerformance(ctx, { from: '2026-03-01', to: '2026-03-10', label: '' }, '2026-03-10');
    const ravi = res.rows.find((r) => r.name === 'Ravi')!;
    expect(ravi).toMatchObject({ jobsAssigned: 2, jobsCompleted: 1, unitsCompleted: 100, onTimeRate: 100, delayedOpenJobs: 1 });
  });

  it('detects low stock with severity', async () => {
    const res = await new MappedInventoryAdapter(ds).getLowStock(ctx);
    expect(res.rows.map((r) => [r.sku, r.severity, r.shortage_qty])).toEqual([
      ['A', 'critical', 10],
      ['B', 'high', 6],
    ]);
  });

  it('groups outstanding receivables by customer', async () => {
    const res = await new MappedAccountsAdapter(ds).getOutstanding(ctx, '2026-03-11');
    expect(res.rows).toEqual([
      { customer_name: 'Apex', invoices: 2, outstanding: 1300, overdue: 1000, oldest_due_date: '2026-03-01', max_days_overdue: 10 },
    ]);
  });
});
