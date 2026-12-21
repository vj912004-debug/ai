import { ResolvedMapping, quoteIdent } from '../mapping';
import { AggregateOptions, Filter, MAX_QUERY_LIMIT, QueryOptions } from './datasource.interface';

export interface BuiltQuery {
  text: string;
  values: unknown[];
}

const OPS: Record<string, string> = { eq: '=', neq: '<>', lt: '<', lte: '<=', gt: '>', gte: '>=' };

/**
 * Builds parameterized SQL from canonical query options. Identifiers come
 * only from the validated client mapping (never from the AI); every value is
 * a bind parameter. This is the ONLY place SQL is produced for client data.
 */
export class SqlBuilder {
  private values: unknown[] = [];

  constructor(
    private readonly mapping: ResolvedMapping,
    private readonly defaultSchema?: string,
  ) {}

  private param(v: unknown): string {
    this.values.push(v);
    return `$${this.values.length}`;
  }

  private table(): string {
    const t = this.mapping.mapping.table;
    if (!t) throw new Error(`Entity ${this.mapping.entity} has no "table" in its mapping`);
    return quoteIdent(t.includes('.') || !this.defaultSchema ? t : `${this.defaultSchema}.${t}`, 'table');
  }

  private col(field: string): string {
    return quoteIdent(this.mapping.column(field));
  }

  private where(filters: Filter[] = [], comparisons: QueryOptions['fieldComparisons'] = []): string {
    const parts: string[] = [];
    for (const f of this.mapping.mapping.filter ?? []) {
      parts.push(`${quoteIdent(f.column)} = ${this.param(f.value)}`);
    }
    for (const f of filters) parts.push(this.filterSql(f));
    for (const c of comparisons ?? []) {
      parts.push(`${this.col(c.left)} ${OPS[c.op]} ${this.col(c.right)}`);
    }
    return parts.length ? ` WHERE ${parts.join(' AND ')}` : '';
  }

  private filterSql(f: Filter): string {
    const col = this.col(f.field);
    switch (f.op) {
      case 'is_null':
        return `${col} IS NULL`;
      case 'not_null':
        return `${col} IS NOT NULL`;
      case 'in':
      case 'nin': {
        const vals = this.mapping.toPhysicalValues(f.field, f.value);
        if (!vals.length) return f.op === 'in' ? 'FALSE' : 'TRUE';
        return `${col} ${f.op === 'in' ? '=' : '<>'} ${f.op === 'in' ? 'ANY' : 'ALL'}(${this.param(vals.map(String))}::text[])`;
      }
      case 'ilike':
        return `${col}::text ILIKE ${this.param(`%${escapeLike(String(f.value ?? ''))}%`)}`;
      case 'eq':
      case 'neq': {
        const vals = this.mapping.toPhysicalValues(f.field, f.value);
        if (vals.length > 1) {
          return `${col}::text ${f.op === 'eq' ? '= ANY' : '<> ALL'}(${this.param(vals.map(String))}::text[])`;
        }
        return `${col} ${OPS[f.op]} ${this.param(vals[0])}`;
      }
      case 'lt':
      case 'lte':
      case 'gt':
      case 'gte':
        return `${col} ${OPS[f.op]} ${this.param(f.value)}`;
      default:
        throw new Error(`Unsupported filter operator: ${String((f as Filter).op)}`);
    }
  }

  private orderBy(order: QueryOptions['orderBy'], allowAliases: string[] = []): string {
    if (!order?.length) return '';
    const parts = order.map((o) => {
      const dir = o.direction === 'desc' ? 'DESC' : 'ASC';
      const target = allowAliases.includes(o.field) ? quoteIdent(o.field) : this.col(o.field);
      return `${target} ${dir} NULLS LAST`;
    });
    return ` ORDER BY ${parts.join(', ')}`;
  }

  select(options: QueryOptions): BuiltQuery {
    this.values = [];
    const fields = options.fields?.length ? options.fields : [...this.mapping.fields];
    const cols = fields.map((f) => {
      if (!this.mapping.fields.includes(f)) throw new Error(`Unknown field "${f}" for entity ${this.mapping.entity}`);
      return this.mapping.isAvailable(f) ? `${this.col(f)} AS ${quoteIdent(f)}` : `NULL AS ${quoteIdent(f)}`;
    });
    const where = this.where(options.filters, options.fieldComparisons);
    const limit = Math.min(Math.max(1, options.limit ?? 500), MAX_QUERY_LIMIT);
    const text = `SELECT ${cols.join(', ')} FROM ${this.table()}${where}${this.orderBy(options.orderBy)} LIMIT ${limit}`;
    return { text, values: this.values };
  }

  aggregate(options: AggregateOptions): BuiltQuery {
    this.values = [];
    const groupCols = options.groupBy.map((g) => `${this.col(g)} AS ${quoteIdent(g)}`);
    const metrics = options.metrics.map((m) => {
      quoteIdent(m.as, 'alias');
      if (m.fn === 'count') return `COUNT(${m.field ? this.col(m.field) : '*'})::bigint AS ${quoteIdent(m.as)}`;
      if (!m.field) throw new Error(`Metric ${m.fn} needs a field`);
      return `${m.fn.toUpperCase()}(${this.col(m.field)})::numeric AS ${quoteIdent(m.as)}`;
    });
    const where = this.where(options.filters);
    const group = options.groupBy.length ? ` GROUP BY ${options.groupBy.map((g) => this.col(g)).join(', ')}` : '';
    const aliases = options.metrics.map((m) => m.as);
    const limit = Math.min(Math.max(1, options.limit ?? 1000), MAX_QUERY_LIMIT);
    const text = `SELECT ${[...groupCols, ...metrics].join(', ')} FROM ${this.table()}${where}${group}${this.orderBy(
      options.orderBy,
      aliases,
    )} LIMIT ${limit}`;
    return { text, values: this.values };
  }
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}
