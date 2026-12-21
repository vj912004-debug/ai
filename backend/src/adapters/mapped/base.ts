import { DataSource, Filter } from '../datasources/datasource.interface';
import { EntityName, Row } from '../canonical';
import { AdapterResult } from '../interfaces';

export function n(v: unknown): number {
  if (v === null || v === undefined || v === '') return 0;
  const x = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
}

export function s(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

export function round(v: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export function rangeFilters(field: string, from?: string, to?: string): Filter[] {
  const f: Filter[] = [];
  if (from) f.push({ field, op: 'gte', value: from });
  if (to) f.push({ field, op: 'lte', value: to });
  return f;
}

/** Shared plumbing for adapters implemented on top of a generic DataSource. */
export abstract class MappedAdapterBase {
  constructor(protected readonly ds: DataSource) {}

  protected result<T = Row>(entity: EntityName, rows: T[], limit?: number): AdapterResult<T> {
    return {
      rows,
      source: this.ds.describe(entity),
      asOf: new Date().toISOString(),
      truncated: limit !== undefined && rows.length >= limit,
    };
  }

  protected sourceOf(...entities: EntityName[]): string {
    return entities.map((e) => this.ds.describe(e)).join(' + ');
  }
}
