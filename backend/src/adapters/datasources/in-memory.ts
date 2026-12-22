import { Row } from '../canonical';
import { AggregateOptions, Filter, MAX_QUERY_LIMIT, QueryOptions } from './datasource.interface';

/**
 * Pure in-memory implementation of the canonical query semantics. Used by
 * data sources that cannot push everything down (Supabase REST, REST
 * adapters, file data sources) and by unit tests.
 */
function cmp(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  const na = typeof a === 'number' ? a : Number(a);
  const nb = typeof b === 'number' ? b : Number(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && String(a).trim() !== '' && String(b).trim() !== '') return na - nb;
  return String(a).localeCompare(String(b));
}

export function matchFilter(row: Row, f: Filter): boolean {
  const v = row[f.field];
  switch (f.op) {
    case 'eq':
      return Array.isArray(f.value) ? f.value.map(String).includes(String(v)) : cmp(v, f.value) === 0;
    case 'neq':
      return Array.isArray(f.value) ? !f.value.map(String).includes(String(v)) : cmp(v, f.value) !== 0;
    case 'in':
      return (Array.isArray(f.value) ? f.value : [f.value]).map(String).includes(String(v));
    case 'nin':
      return !(Array.isArray(f.value) ? f.value : [f.value]).map(String).includes(String(v));
    case 'lt':
      return v !== null && v !== undefined && cmp(v, f.value) < 0;
    case 'lte':
      return v !== null && v !== undefined && cmp(v, f.value) <= 0;
    case 'gt':
      return v !== null && v !== undefined && cmp(v, f.value) > 0;
    case 'gte':
      return v !== null && v !== undefined && cmp(v, f.value) >= 0;
    case 'ilike':
      return String(v ?? '').toLowerCase().includes(String(f.value ?? '').toLowerCase());
    case 'is_null':
      return v === null || v === undefined || v === '';
    case 'not_null':
      return !(v === null || v === undefined || v === '');
    default:
      return false;
  }
}

export function applyQuery(rows: Row[], options: QueryOptions): Row[] {
  let out = rows.filter((r) => (options.filters ?? []).every((f) => matchFilter(r, f)));
  for (const c of options.fieldComparisons ?? []) {
    out = out.filter((r) => {
      const d = cmp(r[c.left], r[c.right]);
      return c.op === 'lt' ? d < 0 : c.op === 'lte' ? d <= 0 : c.op === 'gt' ? d > 0 : c.op === 'gte' ? d >= 0 : d === 0;
    });
  }
  if (options.orderBy?.length) {
    out = [...out].sort((a, b) => {
      for (const o of options.orderBy!) {
        const d = cmp(a[o.field], b[o.field]);
        if (d !== 0) return o.direction === 'desc' ? -d : d;
      }
      return 0;
    });
  }
  const limit = Math.min(Math.max(1, options.limit ?? 500), MAX_QUERY_LIMIT);
  out = out.slice(0, limit);
  if (options.fields?.length) {
    out = out.map((r) => Object.fromEntries(options.fields!.map((f) => [f, r[f] ?? null])));
  }
  return out;
}

export function applyAggregate(rows: Row[], options: AggregateOptions): Row[] {
  const filtered = rows.filter((r) => (options.filters ?? []).every((f) => matchFilter(r, f)));
  const groups = new Map<string, Row[]>();
  for (const r of filtered) {
    const key = JSON.stringify(options.groupBy.map((g) => r[g] ?? null));
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }
  if (!options.groupBy.length && !groups.size) groups.set('[]', []);
  let out: Row[] = [];
  for (const [key, list] of groups) {
    const keyVals = JSON.parse(key) as unknown[];
    const row: Row = {};
    options.groupBy.forEach((g, i) => (row[g] = keyVals[i]));
    for (const m of options.metrics) {
      const nums = m.field
        ? list.map((r) => r[m.field!]).filter((v) => v !== null && v !== undefined && v !== '').map(Number)
        : [];
      switch (m.fn) {
        case 'count':
          row[m.as] = m.field ? nums.length : list.length;
          break;
        case 'sum':
          row[m.as] = nums.reduce((a, b) => a + b, 0);
          break;
        case 'avg':
          row[m.as] = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
          break;
        case 'min':
          row[m.as] = nums.length ? Math.min(...nums) : 0;
          break;
        case 'max':
          row[m.as] = nums.length ? Math.max(...nums) : 0;
          break;
      }
    }
    out.push(row);
  }
  if (options.orderBy?.length) out = applyQuery(out, { orderBy: options.orderBy, limit: MAX_QUERY_LIMIT });
  return out.slice(0, options.limit ?? 1000);
}
