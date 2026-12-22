import { create } from 'zustand';
import { ApiError, streamChat } from '@/api/client';
import type { ChatEvent, ConversationDetail, MessageAttachments } from '@/api/types';
import { queryClient } from '@/lib/query';

export interface ToolActivity {
  name: string;
  status: 'running' | 'ok' | 'error';
  summary?: string;
  error?: string;
  durationMs?: number;
}

export interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments: MessageAttachments;
  createdAt: string;
  model?: string | null;
  streaming?: boolean;
  tools?: ToolActivity[];
  error?: string;
  durationMs?: number;
}

export interface PendingAttachment {
  id: string;
  filename: string;
}

interface ChatState {
  conversationId: string | null;
  messages: UiMessage[];
  streaming: boolean;
  abort: AbortController | null;
  loadConversation: (detail: ConversationDetail) => void;
  reset: () => void;
  send: (message: string, attachments?: PendingAttachment[]) => Promise<void>;
  stop: () => void;
}

let seq = 0;
const localId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** Apply one streamed event to the assistant message being built (pure, unit-tested). */
export function applyChatEvent(msg: UiMessage, e: ChatEvent): UiMessage {
  switch (e.type) {
    case 'start':
      return { ...msg, model: e.model };
    case 'tool_start':
      return { ...msg, tools: [...(msg.tools ?? []), { name: e.name, status: 'running' }] };
    case 'tool_end': {
      const tools = [...(msg.tools ?? [])];
      const idx = tools.map((t) => t.name === e.name && t.status === 'running').lastIndexOf(true);
      const done: ToolActivity = { name: e.name, status: e.ok ? 'ok' : 'error', summary: e.summary, error: e.error, durationMs: e.durationMs };
      if (idx >= 0) tools[idx] = done;
      else tools.push(done);
      return { ...msg, tools };
    }
    case 'attachments': {
      const a = msg.attachments;
      const b = e.attachments;
      return {
        ...msg,
        attachments: {
          ...a,
          tables: [...(a.tables ?? []), ...(b.tables ?? [])],
          charts: [...(a.charts ?? []), ...(b.charts ?? [])],
          sources: [...(a.sources ?? []), ...(b.sources ?? [])],
          downloads: [...(a.downloads ?? []), ...(b.downloads ?? [])],
        },
      };
    }
    case 'token':
      return { ...msg, content: msg.content + e.text };
    case 'done':
      return {
        ...msg,
        id: e.messageId,
        content: e.content,
        attachments: e.attachments ?? msg.attachments,
        model: e.model,
        durationMs: e.durationMs,
        streaming: false,
      };
    case 'error':
      return { ...msg, error: e.message, streaming: false };
    default:
      return msg;
  }
}

export const useChat = create<ChatState>()((set, get) => ({
  conversationId: null,
  messages: [],
  streaming: false,
  abort: null,

  loadConversation: (detail) => {
    if (get().streaming && get().conversationId === detail.id) return;
    set({
      conversationId: detail.id,
      messages: detail.messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({
          id: m.id,
          role: m.role as 'user' | 'assistant',
          content: m.content,
          attachments: m.attachments ?? {},
          createdAt: m.created_at,
          model: m.model,
          tools: (m.attachments?.toolCalls ?? []).map((t) => ({ name: t.name, status: t.ok ? 'ok' : 'error', durationMs: t.durationMs, error: t.error })),
        })),
    });
  },

  reset: () => {
    get().abort?.abort();
    set({ conversationId: null, messages: [], streaming: false, abort: null });
  },

  stop: () => {
    get().abort?.abort();
  },

  send: async (message, attachments = []) => {
    const text = message.trim();
    if (!text || get().streaming) return;
    const abort = new AbortController();
    const userMsg: UiMessage = {
      id: localId('u'),
      role: 'user',
      content: text,
      attachments: attachments.length ? { documents: attachments } : {},
      createdAt: new Date().toISOString(),
    };
    const assistantId = localId('a');
    const assistant: UiMessage = { id: assistantId, role: 'assistant', content: '', attachments: {}, createdAt: new Date().toISOString(), streaming: true, tools: [] };
    set((s) => ({ messages: [...s.messages, userMsg, assistant], streaming: true, abort }));

    let currentId = assistantId;
    const update = (e: ChatEvent) => {
      if (e.type === 'start' && !get().conversationId) set({ conversationId: e.conversationId });
      set((s) => ({
        messages: s.messages.map((m) => {
          if (m.id !== currentId) return m;
          const next = applyChatEvent(m, e);
          currentId = next.id;
          return next;
        }),
      }));
    };

    try {
      await streamChat({ message: text, conversationId: get().conversationId ?? undefined, attachmentIds: attachments.map((a) => a.id) }, update, abort.signal);
    } catch (err) {
      const aborted = (err as Error).name === 'AbortError';
      const msg = aborted
        ? 'Stopped.'
        : err instanceof ApiError
          ? err.status === 401 || err.status === 403
            ? `Not authorised: ${err.message}`
            : err.message
          : 'Could not reach the AI service. Check your connection and the server status.';
      set((s) => ({
        messages: s.messages.map((m) => (m.id === currentId ? { ...m, streaming: false, error: aborted && m.content ? undefined : msg } : m)),
      }));
    } finally {
      set((s) => ({
        streaming: false,
        abort: null,
        messages: s.messages.map((m) => (m.id === currentId && m.streaming ? { ...m, streaming: false } : m)),
      }));
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      const id = get().conversationId;
      if (id) void queryClient.invalidateQueries({ queryKey: ['conversation', id] });
    }
  },
}));
