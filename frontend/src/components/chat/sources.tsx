import { useState } from 'react';
import { ChevronDown, Database, FileText, FileBarChart, Server, Users } from 'lucide-react';
import type { DataSourceRef } from '@/api/types';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

const ICONS = { erp: Database, crm: Users, document: FileText, report: FileBarChart, system: Server } as const;

/** Deduplicated list of where an answer's facts came from, with "as of" timestamps. */
export function dedupeSources(sources: DataSourceRef[]): DataSourceRef[] {
  const seen = new Map<string, DataSourceRef>();
  for (const s of sources) {
    const key = `${s.type}|${s.name}|${s.detail ?? ''}`;
    if (!seen.has(key)) seen.set(key, s);
  }
  return [...seen.values()];
}

export function Sources({ sources }: { sources: DataSourceRef[] }) {
  const [open, setOpen] = useState(false);
  const list = dedupeSources(sources);
  if (!list.length) return null;
  const latest = list.map((s) => s.asOf).sort().at(-1);
  return (
    <div className="rounded-lg border bg-muted/30 text-xs" data-testid="sources">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-muted-foreground hover:text-foreground" aria-expanded={open}>
        <Database className="h-3.5 w-3.5" />
        <span className="font-medium">
          {list.length} source{list.length === 1 ? '' : 's'}
        </span>
        {latest && <span className="hidden sm:inline">· data as of {formatDate(latest, true)}</span>}
        <ChevronDown className={cn('ml-auto h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="space-y-1.5 border-t px-3 py-2">
          {list.map((s, i) => {
            const Icon = ICONS[s.type] ?? Database;
            return (
              <li key={i} className="flex items-start gap-2">
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="font-medium text-foreground">{s.name}</div>
                  <div className="text-muted-foreground">
                    {s.detail ? `${s.detail} · ` : ''}as of {formatDate(s.asOf, true)}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
