import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { ToolActivity as Activity } from '@/stores/chat';
import { cn } from '@/lib/utils';

export const toolLabel = (name: string) => name.replace(/^get_/, '').replace(/_/g, ' ');

export function ToolActivity({ tools }: { tools: Activity[] }) {
  if (!tools.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Data lookups">
      {tools.map((t, i) => (
        <span
          key={i}
          title={t.error ?? t.summary ?? t.name}
          className={cn(
            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs',
            t.status === 'error' ? 'border-destructive/40 text-destructive' : 'text-muted-foreground',
          )}
        >
          {t.status === 'running' ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : t.status === 'ok' ? (
            <CheckCircle2 className="h-3 w-3 text-success" />
          ) : (
            <XCircle className="h-3 w-3" />
          )}
          {toolLabel(t.name)}
          {t.durationMs !== undefined && t.status !== 'running' && <span className="opacity-60">{t.durationMs < 1000 ? `${t.durationMs}ms` : `${(t.durationMs / 1000).toFixed(1)}s`}</span>}
        </span>
      ))}
    </div>
  );
}
