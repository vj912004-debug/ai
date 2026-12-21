import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import type { TablePayload } from '@/api/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { compareValues, formatCell, statusTone, toCsv } from '@/lib/format';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 10;

export function DataTable({ table, currency }: { table: TablePayload; currency?: string }) {
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let out = q ? table.rows.filter((r) => table.columns.some((c) => String(r[c.key] ?? '').toLowerCase().includes(q))) : table.rows;
    if (sort) {
      out = [...out].sort((a, b) => compareValues(a[sort.key], b[sort.key]) * (sort.dir === 'asc' ? 1 : -1));
    }
    return out;
  }, [table, filter, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);

  const toggleSort = (key: string) => {
    setSort((s) => (s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null));
    setPage(0);
  };

  const exportCsv = () => {
    const blob = new Blob(['\ufeff' + toCsv(table.columns, rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${table.title.replace(/[^\w-]+/g, '_').toLowerCase() || 'table'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div className="overflow-hidden rounded-lg border bg-card" data-testid="data-table">
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <div className="mr-auto min-w-0">
          <div className="truncate text-sm font-semibold">{table.title}</div>
          <div className="text-xs text-muted-foreground">
            {rows.length === table.rows.length ? `${table.rows.length} rows` : `${rows.length} of ${table.rows.length} rows`}
            {table.totalRows && table.totalRows > table.rows.length ? ` (showing first ${table.rows.length} of ${table.totalRows})` : ''}
          </div>
        </div>
        {table.rows.length > 5 && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(0);
              }}
              placeholder="Filter…"
              aria-label="Filter rows"
              className="h-8 w-36 pl-7 text-xs sm:w-44"
            />
          </div>
        )}
        <Button variant="outline" size="sm" onClick={exportCsv} title="Export CSV">
          <Download /> CSV
        </Button>
      </div>
      <div className="max-w-full overflow-x-auto scrollbar-thin">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr>
              {table.columns.map((c) => {
                const numeric = c.type === 'number' || c.type === 'currency' || c.type === 'percent';
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} className={cn('whitespace-nowrap px-3 py-2 font-medium text-muted-foreground', numeric ? 'text-right' : 'text-left')}>
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className={cn('inline-flex items-center gap-1 hover:text-foreground', active && 'text-foreground')}
                      aria-label={`Sort by ${c.label}`}
                    >
                      {c.label}
                      {active ? sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : <ArrowUpDown className="h-3 w-3 opacity-40" />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, i) => (
              <tr key={i} className="border-t hover:bg-muted/30">
                {table.columns.map((c) => {
                  const numeric = c.type === 'number' || c.type === 'currency' || c.type === 'percent';
                  const v = row[c.key];
                  return (
                    <td key={c.key} className={cn('whitespace-nowrap px-3 py-1.5', numeric && 'text-right tabular-nums')}>
                      {c.type === 'status' && v ? <Badge variant={statusTone(v)}>{String(v)}</Badge> : formatCell(v, c.type, currency)}
                    </td>
                  );
                })}
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={table.columns.length} className="px-3 py-6 text-center text-muted-foreground">
                  No matching rows
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 border-t px-3 py-1.5 text-xs text-muted-foreground">
          Page {current + 1} of {pages}
          <Button variant="ghost" size="icon" className="h-7 w-7" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Previous page">
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} aria-label="Next page">
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  );
}
