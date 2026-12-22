import { useState } from 'react';
import { AlertTriangle, Bot, Check, Copy, Paperclip, User } from 'lucide-react';
import type { UiMessage } from '@/stores/chat';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ChartView } from './chart-view';
import { DataTable } from './data-table';
import { Downloads } from './downloads';
import { Markdown } from './markdown';
import { Sources } from './sources';
import { ToolActivity } from './tool-activity';

export function ChatMessage({ message, currency }: { message: UiMessage; currency?: string }) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';
  const a = message.attachments ?? {};

  const copy = async () => {
    await navigator.clipboard?.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (isUser) {
    return (
      <div className="flex justify-end gap-3" data-testid="message-user">
        <div className="max-w-[85%] space-y-1.5 sm:max-w-[75%]">
          {a.documents?.length ? (
            <div className="flex flex-wrap justify-end gap-1.5">
              {a.documents.map((d) => (
                <span key={d.id} className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-xs text-muted-foreground">
                  <Paperclip className="h-3 w-3" /> {d.filename}
                </span>
              ))}
            </div>
          ) : null}
          <div className="whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-sm text-primary-foreground">{message.content}</div>
        </div>
        <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary sm:flex">
          <User className="h-4 w-4" />
        </div>
      </div>
    );
  }

  const thinking = message.streaming && !message.content;
  return (
    <div className="group flex gap-3" data-testid="message-assistant">
      <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary sm:flex">
        <Bot className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        {message.tools?.length ? <ToolActivity tools={message.tools} /> : null}
        {thinking && !message.tools?.some((t) => t.status === 'running') && (
          <div className="flex items-center gap-1.5 py-2" aria-label="Thinking">
            {[0, 150, 300].map((d) => (
              <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground/50" style={{ animationDelay: `${d}ms` }} />
            ))}
          </div>
        )}
        {message.content && <Markdown content={message.content} className={cn(message.streaming && 'typing-caret')} />}
        {a.charts?.map((c, i) => <ChartView key={`c${i}`} chart={c} />)}
        {a.tables?.map((t, i) => <DataTable key={`t${i}`} table={t} currency={currency} />)}
        {a.downloads?.length ? <Downloads downloads={a.downloads} /> : null}
        {a.sources?.length ? <Sources sources={a.sources} /> : null}
        {message.error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {message.error}
          </div>
        )}
        {!message.streaming && message.content && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <Button variant="ghost" size="sm" className="h-7 px-2" onClick={copy} aria-label="Copy answer">
              {copied ? <Check /> : <Copy />}
            </Button>
            {message.model && <span>{message.model}</span>}
            {message.durationMs ? <span>· {(message.durationMs / 1000).toFixed(1)}s</span> : null}
          </div>
        )}
      </div>
    </div>
  );
}
