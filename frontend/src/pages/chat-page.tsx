import { useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Bot, Sparkles } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useChat } from '@/stores/chat';
import { useCurrency, useHasPermission, useStatus } from '@/hooks/use-status';
import { ChatMessage } from '@/components/chat/message';
import { Composer } from '@/components/chat/composer';
import { Skeleton } from '@/components/ui/skeleton';

const FALLBACK_QUESTIONS = [
  'Which production jobs are delayed?',
  'Show pending processing sheets',
  'Which materials are below minimum stock?',
  'Summarise today’s production',
  'Which customers have outstanding payments?',
  'Which leads need follow-up this week?',
];

export function ChatPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { conversationId, messages, streaming, send, stop, loadConversation, reset } = useChat();
  const status = useStatus();
  const currency = useCurrency();
  const canUpload = useHasPermission('ai.documents.write');
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const conversation = useQuery({ queryKey: ['conversation', id], queryFn: () => api.conversation(id!), enabled: Boolean(id) });

  // Route -> store
  useEffect(() => {
    if (!id) {
      if (conversationId && !streaming) reset();
      return;
    }
    if (conversation.data) loadConversation(conversation.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, conversation.data]);

  // Store -> route (a new conversation got its id from the server)
  useEffect(() => {
    if (conversationId && conversationId !== id && (streaming || !id)) navigate(`/c/${conversationId}`, { replace: !id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // Auto-scroll while streaming unless the user scrolled up
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const suggestions = status.data?.suggestedQuestions?.length ? status.data.suggestedQuestions : FALLBACK_QUESTIONS;
  const empty = messages.length === 0 && !id;
  const visibleMessages = !id || id === conversationId ? messages : [];
  const authError = status.error instanceof ApiError && (status.error.status === 401 || status.error.status === 403);

  const ask = (q: string, attachments: { id: string; filename: string }[] = []) => {
    stickToBottom.current = true;
    void send(q, attachments);
  };

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
          {id && id !== conversationId && conversation.isLoading && (
            <div className="space-y-4">
              <Skeleton className="ml-auto h-10 w-2/3" />
              <Skeleton className="h-24 w-full" />
            </div>
          )}
          {id && conversation.error && (
            <div className="flex items-center gap-2 rounded-lg border px-4 py-3 text-sm text-muted-foreground">
              <AlertCircle className="h-4 w-4" /> {(conversation.error as Error).message}
            </div>
          )}

          {empty ? (
            <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Bot className="h-6 w-6" />
              </div>
              <h1 className="text-2xl font-semibold tracking-tight">How can I help{status.data?.client.name ? `, ${status.data.client.name}` : ''}?</h1>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                Answers come from live ERP and CRM data through approved, read-only functions, and from your uploaded documents. Every answer shows its sources.
              </p>
              {authError && (
                <p className="mt-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
                  You are not signed in. Open Settings to connect with your account or an API key.
                </p>
              )}
              <div className="mt-8 grid w-full gap-2 sm:grid-cols-2" data-testid="suggestions">
                {suggestions.slice(0, 6).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => ask(q)}
                    disabled={streaming}
                    className="flex items-start gap-2 rounded-xl border bg-card px-4 py-3 text-left text-sm transition-colors hover:bg-accent disabled:opacity-50"
                  >
                    <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6" aria-live="polite">
              {visibleMessages.map((m) => (
                <ChatMessage key={m.id} message={m} currency={currency} />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="shrink-0 border-t bg-background/80 backdrop-blur">
        <div className="mx-auto w-full max-w-3xl px-4 pt-3 safe-bottom sm:px-6">
          <Composer onSend={ask} onStop={stop} streaming={streaming} canUpload={canUpload} />
          <p className="mt-2 text-center text-[11px] text-muted-foreground">
            Read-only access · AI can make mistakes, so check the sources and timestamps. Data changes always need human approval.
          </p>
        </div>
      </div>
    </div>
  );
}
