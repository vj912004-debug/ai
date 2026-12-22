import { useStatus } from '@/hooks/use-status';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ApiError } from '@/api/client';
import { cn } from '@/lib/utils';

export function ModelStatus({ compact = false }: { compact?: boolean }) {
  const { data, error, isLoading } = useStatus();
  const unauthorised = error instanceof ApiError && (error.status === 401 || error.status === 403);
  const state = isLoading ? 'checking' : error ? (unauthorised ? 'auth' : 'offline') : data!.status;
  const label = { checking: 'Checking…', auth: 'Sign in required', offline: 'Server offline', ready: 'AI ready', degraded: 'AI degraded' }[state];
  const color = { checking: 'bg-muted-foreground', auth: 'bg-warning', offline: 'bg-destructive', ready: 'bg-success', degraded: 'bg-warning' }[state];

  const detail = data ? (
    <div className="space-y-0.5">
      <div>
        Model: {data.model.chatModel.name} {data.model.chatModel.available ? (data.model.chatModel.loaded ? '(loaded)' : '(installed)') : '(not installed)'}
      </div>
      <div>Embeddings: {data.model.embeddingModel.name} {data.model.embeddingModel.available ? '✓' : '✗'}</div>
      <div>Database: {data.database.ok ? 'connected' : 'unavailable'}</div>
      <div>
        Client: {data.client.name} · {data.client.domains.length} data domains
      </div>
      {!data.model.reachable && <div>Ollama is not reachable. Answers fall back to data-only summaries.</div>}
    </div>
  ) : (
    <div>{(error as Error | null)?.message ?? 'Checking status…'}</div>
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className={cn('flex min-w-0 items-center gap-2 rounded-md text-xs text-muted-foreground', !compact && 'px-2 py-1.5')} data-testid="model-status" tabIndex={0}>
          <span className="relative flex h-2 w-2 shrink-0">
            {state === 'ready' && <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-50', color)} />}
            <span className={cn('relative inline-flex h-2 w-2 rounded-full', color)} />
          </span>
          {!compact && (
            <span className="truncate">
              {label}
              {data && state !== 'offline' ? ` · ${data.model.chatModel.name}` : ''}
            </span>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" align="start" className="max-w-xs">
        {detail}
      </TooltipContent>
    </Tooltip>
  );
}
