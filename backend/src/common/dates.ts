/**
 * Date helpers that respect the client's timezone. All ERP period logic goes
 * through here so "today" means today for the client, not for the server.
 */
export type Period =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year'
  | 'last_7_days'
  | 'last_30_days'
  | 'custom';

export const PERIODS: Period[] = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'this_quarter',
  'this_year',
  'last_7_days',
  'last_30_days',
  'custom',
];

export interface DateRange {
  from: string; // inclusive YYYY-MM-DD
  to: string; // inclusive YYYY-MM-DD
  label: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(v: unknown): v is string {
  return typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
}

/** YYYY-MM-DD for `now` in the given IANA timezone. */
export function todayInTz(tz: string, now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(now);
}

function toDate(iso: string): Date {
  return new Date(iso + 'T00:00:00Z');
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return fmt(d);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((toDate(toIso).getTime() - toDate(fromIso).getTime()) / 86400000);
}

export function resolvePeriod(period: Period | undefined, tz: string, from?: string, to?: string, now = new Date()): DateRange {
  if (from || to) {
    if (from && !isIsoDate(from)) throw new Error(`Invalid "from" date: ${from}`);
    if (to && !isIsoDate(to)) throw new Error(`Invalid "to" date: ${to}`);
    const f = from ?? to!;
    const t = to ?? from!;
    if (f > t) throw new Error('"from" must be before "to"');
    return { from: f, to: t, label: f === t ? f : `${f} to ${t}` };
  }
  const today = todayInTz(tz, now);
  const d = toDate(today);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (period ?? 'today') {
    case 'today':
      return { from: today, to: today, label: `Today (${today})` };
    case 'yesterday': {
      const yd = addDays(today, -1);
      return { from: yd, to: yd, label: `Yesterday (${yd})` };
    }
    case 'this_week': {
      const start = addDays(today, -dow);
      return { from: start, to: today, label: `This week (${start} to ${today})` };
    }
    case 'last_week': {
      const start = addDays(today, -dow - 7);
      return { from: start, to: addDays(start, 6), label: `Last week (${start} to ${addDays(start, 6)})` };
    }
    case 'this_month': {
      const start = fmt(new Date(Date.UTC(y, m, 1)));
      return { from: start, to: today, label: `This month (${start} to ${today})` };
    }
    case 'last_month': {
      const start = fmt(new Date(Date.UTC(y, m - 1, 1)));
      const end = fmt(new Date(Date.UTC(y, m, 0)));
      return { from: start, to: end, label: `Last month (${start} to ${end})` };
    }
    case 'this_quarter': {
      const start = fmt(new Date(Date.UTC(y, Math.floor(m / 3) * 3, 1)));
      return { from: start, to: today, label: `This quarter (${start} to ${today})` };
    }
    case 'this_year': {
      const start = `${y}-01-01`;
      return { from: start, to: today, label: `This year (${start} to ${today})` };
    }
    case 'last_7_days': {
      const start = addDays(today, -6);
      return { from: start, to: today, label: `Last 7 days (${start} to ${today})` };
    }
    case 'last_30_days': {
      const start = addDays(today, -29);
      return { from: start, to: today, label: `Last 30 days (${start} to ${today})` };
    }
    case 'custom':
      throw new Error('Custom period requires "from" and/or "to"');
    default:
      throw new Error(`Unknown period: ${String(period)}`);
  }
}

/** Equivalent previous range of the same length (for comparisons). */
export function previousRange(range: DateRange, period?: Period): DateRange {
  if (period === 'this_month') {
    // Month-to-date vs the full previous month is what managers usually expect.
    const d = toDate(range.from);
    const start = fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)));
    const end = fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0)));
    return { from: start, to: end, label: `Last month (${start} to ${end})` };
  }
  const len = daysBetween(range.from, range.to) + 1;
  const to = addDays(range.from, -1);
  const from = addDays(to, -(len - 1));
  return { from, to, label: `${from} to ${to}` };
}

export function toDateOnly(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const s = String(value);
  if (ISO_DATE.test(s.slice(0, 10))) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}
