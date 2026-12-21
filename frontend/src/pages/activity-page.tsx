import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { api } from '@/api/client';
import { Page } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDate, statusTone } from '@/lib/format';

export function ActivityPage() {
  const logs = useQuery({ queryKey: ['activity'], queryFn: () => api.activity(200) });
  return (
    <Page
      title="AI activity log"
      description="Every question, data lookup, document and report action, recorded per client (sensitive values redacted)."
      actions={
        <Button variant="outline" size="sm" onClick={() => void logs.refetch()} disabled={logs.isFetching}>
          <RefreshCw className={logs.isFetching ? 'animate-spin' : ''} /> Refresh
        </Button>
      }
    >
      {logs.error && <p className="text-sm text-destructive">{(logs.error as Error).message}</p>}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Time</th>
                <th className="px-4 py-2 font-medium">User</th>
                <th className="px-4 py-2 font-medium">Action</th>
                <th className="px-4 py-2 font-medium">Detail</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 text-right font-medium">ms</th>
              </tr>
            </thead>
            <tbody>
              {logs.data?.map((l) => (
                <tr key={l.id} className="border-t align-top">
                  <td className="whitespace-nowrap px-4 py-2 text-xs text-muted-foreground">{formatDate(l.created_at, true)}</td>
                  <td className="max-w-[10rem] truncate px-4 py-2 text-xs">{l.user_id ?? '—'}</td>
                  <td className="whitespace-nowrap px-4 py-2">
                    {l.action}
                    {l.tool ? <span className="text-muted-foreground"> · {l.tool}</span> : null}
                  </td>
                  <td className="max-w-md px-4 py-2 text-xs text-muted-foreground">
                    <div className="line-clamp-2">{l.output_summary ?? (l.input ? JSON.stringify(l.input) : '')}</div>
                  </td>
                  <td className="px-4 py-2">
                    <Badge variant={l.status === 'success' ? 'success' : statusTone(l.status)}>{l.status}</Badge>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums text-xs">{l.duration_ms ?? ''}</td>
                </tr>
              ))}
              {logs.data?.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    No activity yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </Page>
  );
}
