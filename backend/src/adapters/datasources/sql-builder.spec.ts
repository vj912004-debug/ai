import { ResolvedMapping, resolveMappings } from '../mapping';
import { SqlBuilder } from './sql-builder';

describe('SqlBuilder (parameterized SQL from client mappings)', () => {
  const mapping = new ResolvedMapping('production_jobs', {
    table: 'erp.work_orders',
    columns: { job_no: 'wo_no', completed_at: null },
    values: { status: { completed: ['DONE', 'CLOSED'], pending: ['OPEN'] } },
    filter: [{ column: 'company_id', value: 7 }],
  });

  it('maps canonical fields to physical columns with aliases', () => {
    const q = new SqlBuilder(mapping).select({ fields: ['job_no', 'status', 'completed_at'], limit: 10 });
    expect(q.text).toBe(
      'SELECT "wo_no" AS "job_no", "status" AS "status", NULL AS "completed_at" FROM "erp"."work_orders" WHERE "company_id" = $1 LIMIT 10',
    );
    expect(q.values).toEqual([7]);
  });

  it('binds every value as a parameter and translates status codes', () => {
    const q = new SqlBuilder(mapping).select({
      fields: ['job_no'],
      filters: [
        { field: 'status', op: 'in', value: ['completed', 'pending'] },
        { field: 'customer_name', op: 'ilike', value: "x'; DROP TABLE users; --" },
        { field: 'due_date', op: 'lt', value: '2026-01-01' },
      ],
    });
    expect(q.text).not.toContain('DROP');
    expect(q.text).toContain('"status" = ANY($2::text[])');
    expect(q.text).toContain('"customer_name"::text ILIKE $3');
    expect(q.values).toEqual([7, ['DONE', 'CLOSED', 'OPEN'], "%x'; DROP TABLE users; --%", '2026-01-01']);
  });

  it('escapes LIKE wildcards', () => {
    const q = new SqlBuilder(mapping).select({ fields: ['job_no'], filters: [{ field: 'product', op: 'ilike', value: '50%_off' }] });
    expect(q.values[1]).toBe('%50\\%\\_off%');
  });

  it('clamps limits', () => {
    expect(new SqlBuilder(mapping).select({ limit: 1e9 }).text).toMatch(/LIMIT 5000$/);
    expect(new SqlBuilder(mapping).select({ limit: -4 }).text).toMatch(/LIMIT 1$/);
  });

  it('builds aggregates with validated aliases', () => {
    const q = new SqlBuilder(mapping).aggregate({
      groupBy: ['engineer'],
      metrics: [{ fn: 'count', as: 'jobs' }, { fn: 'sum', field: 'quantity', as: 'qty' }],
      orderBy: [{ field: 'qty', direction: 'desc' }],
    });
    expect(q.text).toContain('COUNT(*)::bigint AS "jobs"');
    expect(q.text).toContain('SUM("quantity")::numeric AS "qty"');
    expect(q.text).toContain('GROUP BY "engineer"');
    expect(q.text).toContain('ORDER BY "qty" DESC');
    expect(() => new SqlBuilder(mapping).aggregate({ groupBy: [], metrics: [{ fn: 'count', as: 'x"; --' }] })).toThrow();
  });

  it('rejects unknown fields and unsafe identifiers in mappings', () => {
    expect(() => new SqlBuilder(mapping).select({ fields: ['password'] })).toThrow(/Unknown field/);
    expect(() => new ResolvedMapping('inventory_items', { table: 'items; DROP TABLE x' })).toThrow(/Invalid table/);
    expect(() => new ResolvedMapping('inventory_items', { table: 'items', columns: { sku: 'code"--' } })).toThrow(/Invalid column/);
    expect(() => resolveMappings({ not_an_entity: { table: 'x' } })).toThrow(/Unknown canonical entity/);
  });

  it('translates physical rows back to canonical values', () => {
    expect(mapping.toCanonicalValue('status', 'CLOSED')).toBe('completed');
    expect(mapping.toCanonicalValue('status', 'WEIRD')).toBe('WEIRD');
  });
});
