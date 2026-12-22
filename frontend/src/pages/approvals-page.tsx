import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ShieldCheck, X } from 'lucide-react';
import { api } from '@/api/client';
import { Page } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useHasPermission } from '@/hooks/use-status';
import { formatDate, statusTone } from '@/lib/format';

export function ApprovalsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('pending');
  const canApprove = useHasPermission('ai.actions.approve');
  const actions = useQuery({ queryKey: ['actions', status], queryFn: () => api.actions(status === 'all' ? undefined : status) });
  const decide = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) => {
      const note = window.prompt(approve ? 'Approval note (optional)' : 'Reason for rejection (optional)') ?? undefined;
      return approve ? api.approveAction(id, note) : api.rejectAction(id, note);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['actions'] }),
  });

  return (
    <Page
      title="Approvals"
      description="The AI never changes business data. It can only propose a change; a different person must approve it, and approved changes are applied by your own ERP processes."
    >
      <Tabs value={status} onValueChange={setStatus}>
        <TabsList>
          <TabsTrigger value="pending">Pending</TabsTrigger>
          <TabsTrigger value="approved">Approved</TabsTrigger>
          <TabsTrigger value="rejected">Rejected</TabsTrigger>
          <TabsTrigger value="all">All</TabsTrigger>
        </TabsList>
      </Tabs>
      {decide.error && <p className="text-sm text-destructive">{(decide.error as Error).message}</p>}
      {actions.error && <p className="text-sm text-destructive">{(actions.error as Error).message}</p>}
      {actions.data?.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-sm text-muted-foreground">
            <ShieldCheck className="h-6 w-6" /> Nothing here.
          </CardContent>
        </Card>
      )}
      <div className="space-y-3">
        {actions.data?.map((a) => (
          <Card key={a.id}>
            <CardContent className="space-y-3 pt-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{a.action_type}</Badge>
                <Badge variant={statusTone(a.status)}>{a.status}</Badge>
                <span className="ml-auto text-xs text-muted-foreground">
                  Requested by {a.requested_by ?? 'unknown'} · {formatDate(a.created_at, true)}
                </span>
              </div>
              <p className="text-sm">{a.description}</p>
              {Object.keys(a.payload ?? {}).length > 0 && (
                <pre className="max-h-48 overflow-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(a.payload, null, 2)}</pre>
              )}
              {a.decided_by && (
                <p className="text-xs text-muted-foreground">
                  {a.status} by {a.decided_by}
                  {a.decided_at ? ` · ${formatDate(a.decided_at, true)}` : ''}
                  {a.decision_note ? ` · “${a.decision_note}”` : ''}
                </p>
              )}
              {a.status === 'pending' && canApprove && (
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => decide.mutate({ id: a.id, approve: true })} disabled={decide.isPending}>
                    <Check /> Approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => decide.mutate({ id: a.id, approve: false })} disabled={decide.isPending}>
                    <X /> Reject
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </Page>
  );
}
