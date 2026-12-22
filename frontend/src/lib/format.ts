import type { TableColumn } from '@/api/types';

const CURRENCY_LOCALE: Record<string, string> = { INR: 'en-IN', USD: 'en-US', EUR: 'de-DE', GBP: 'en-GB', AED: 'en-AE' };

export function localeFor(currency?: string): string {
  return (currency && CURRENCY_LOCALE[currency]) || (typeof navigator !== 'undefined' ? navigator.language : 'en-US');
}

export function isNumeric(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function formatNumber(v: number, locale?: string, maxFractionDigits = 2): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: maxFractionDigits }).format(v);
}

export function formatCurrency(v: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat(localeFor(currency), { style: 'currency', currency, maximumFractionDigits: 2 }).format(v);
  } catch {
    return `${currency} ${formatNumber(v)}`;
  }
}

export function formatDate(v: string | Date, withTime = false): string {
  const d = typeof v === 'string' ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v) : v;
  if (Number.isNaN(d.getTime())) return String(v);
  return new Intl.DateTimeFormat(undefined, withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(d);
}

export function formatRelative(v: string | Date, now: Date = new Date()): string {
  const d = typeof v === 'string' ? new Date(v) : v;
  const diff = (now.getTime() - d.getTime()) / 1000;
  if (Number.isNaN(diff)) return '';
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)}d ago`;
  return formatDate(d);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Render a table cell value for display according to its column type. */
export function formatCell(value: unknown, type: TableColumn['type'], currency?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  switch (type) {
    case 'currency':
      return isNumeric(value) ? formatCurrency(value, currency) : String(value);
    case 'number':
      return isNumeric(value) ? formatNumber(value, localeFor(currency)) : String(value);
    case 'percent':
      return isNumeric(value) ? `${formatNumber(value, undefined, 1)}%` : String(value);
    case 'date':
      return typeof value === 'string' || value instanceof Date ? formatDate(value as string) : String(value);
    default:
      if (typeof value === 'object') return JSON.stringify(value);
      return String(value);
  }
}

/** Comparator used for interactive table sorting (numbers numerically, dates/strings naturally). */
export function compareValues(a: unknown, b: unknown): number {
  const aEmpty = a === null || a === undefined || a === '';
  const bEmpty = b === null || b === undefined || b === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;
  if (isNumeric(a) && isNumeric(b)) return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

export function statusTone(value: unknown): 'success' | 'warning' | 'destructive' | 'secondary' {
  const v = String(value ?? '').toLowerCase();
  if (/(complete|done|closed|won|paid|approved|ready|received|ok|active)/.test(v)) return 'success';
  if (/(delay|overdue|fail|reject|lost|cancel|critical|shortage|out of stock)/.test(v)) return 'destructive';
  if (/(pending|progress|hold|open|draft|partial|due|low|waiting|processing)/.test(v)) return 'warning';
  return 'secondary';
}

/** CSV export of a table payload (RFC 4180 quoting, formula-injection safe). */
export function toCsv(columns: TableColumn[], rows: Record<string, unknown>[]): string {
  const esc = (v: unknown) => {
    let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.label)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => esc(row[c.key])).join(','));
  return lines.join('\r\n');
}
