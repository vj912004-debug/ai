import { applyAggregate, applyQuery } from './in-memory';

const rows = [
  { sku: 'A', name: 'Bolt', quantity: 5, reorder_level: 10, category: 'BO' },
  { sku: 'B', name: 'Nut', quantity: 50, reorder_level: 10, category: 'BO' },
  { sku: 'C', name: 'Steel bar', quantity: 0, reorder_level: 100, category: 'RM' },
];

describe('in-memory query semantics', () => {
  it('filters, compares fields, sorts and limits', () => {
    const out = applyQuery(rows, {
      fieldComparisons: [{ left: 'quantity', op: 'lte', right: 'reorder_level' }],
      orderBy: [{ field: 'quantity', direction: 'asc' }],
    });
    expect(out.map((r) => r.sku)).toEqual(['C', 'A']);
    expect(applyQuery(rows, { filters: [{ field: 'name', op: 'ilike', value: 'BAR' }] })).toHaveLength(1);
    expect(applyQuery(rows, { filters: [{ field: 'category', op: 'in', value: ['RM'] }] })[0].sku).toBe('C');
    expect(applyQuery(rows, { limit: 1 })).toHaveLength(1);
  });

  it('aggregates by group', () => {
    const out = applyAggregate(rows, {
      groupBy: ['category'],
      metrics: [{ fn: 'count', as: 'n' }, { fn: 'sum', field: 'quantity', as: 'qty' }],
      orderBy: [{ field: 'qty', direction: 'desc' }],
    });
    expect(out).toEqual([
      { category: 'BO', n: 2, qty: 55 },
      { category: 'RM', n: 1, qty: 0 },
    ]);
  });
});
