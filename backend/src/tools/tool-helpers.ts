import { DataSourceRef, TableColumn, TablePayload } from '../common/types';
import { DateRange, PERIODS, Period, resolvePeriod } from '../common/dates';
import { AdapterResult } from '../adapters/interfaces';
import { ToolContext } from './tool.types';

export const MAX_MODEL_ROWS = 40;

export const periodProps = {
  period: {
    type: 'string',
    enum: PERIODS,
    description: 'Relative period in the company timezone. Use "custom" with from/to for explicit dates.',
  },
  from: { type: 'string', format: 'date', description: 'Start date YYYY-MM-DD (inclusive)' },
  to: { type: 'string', format: 'date', description: 'End date YYYY-MM-DD (inclusive)' },
};

export function rangeFromArgs(args: Record<string, unknown>, tc: ToolContext, fallback: Period): DateRange {
  const period = (args.period as Period | undefined) ?? (args.from || args.to ? 'custom' : fallback);
  return resolvePeriod(
    period === 'custom' && !args.from && !args.to ? fallback : period,
    tc.timezone,
    args.from as string | undefined,
    args.to as string | undefined,
  );
}

export class AdapterNotConfiguredError extends Error {
  constructor(domain: string) {
    super(`The ${domain} module is not connected for this company, so this information is unavailable.`);
  }
}

export function need<T>(adapter: T | undefined, domain: string): T {
  if (!adapter) throw new AdapterNotConfiguredError(domain);
  return adapter;
}

export function source(result: Pick<AdapterResult, 'source' | 'asOf'>, detail?: string, type: DataSourceRef['type'] = 'erp'): DataSourceRef {
  return { type, name: result.source, detail, asOf: result.asOf };
}

export function table(title: string, columns: TableColumn[], rows: Record<string, unknown>[], totalRows?: number): TablePayload {
  return {
    title,
    columns,
    rows: rows.map((r) => Object.fromEntries(columns.map((c) => [c.key, r[c.key] ?? null]))),
    totalRows: totalRows ?? rows.length,
  };
}

/** Trim rows for the model context while telling it how many exist. */
export function forModel(rows: Record<string, unknown>[], keys?: string[], max = MAX_MODEL_ROWS) {
  const picked = keys ? rows.map((r) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null]))) : rows;
  return {
    count: rows.length,
    rows: picked.slice(0, max),
    ...(rows.length > max ? { note: `Showing ${max} of ${rows.length} rows; the full list is in the table shown to the user.` } : {}),
  };
}

export function money(v: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(v);
  } catch {
    return `${currency} ${Math.round(v).toLocaleString('en-IN')}`;
  }
}

export function pct(a: number, b: number): number | null {
  if (!b) return null;
  return Math.round(((a - b) / b) * 1000) / 10;
}
