import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import { routes } from '@/App';
import { queryClient } from '@/lib/query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useChat } from '@/stores/chat';

const status = {
  status: 'ready',
  deploymentMode: 'development',
  model: { provider: 'ollama', reachable: true, chatModel: { name: 'qwen2.5:7b', available: true, loaded: true }, embeddingModel: { name: 'nomic-embed-text', available: true } },
  database: { ok: true },
  client: { id: '1', slug: 'demo', name: 'Demo Industries', timezone: 'Asia/Kolkata', currency: 'INR', domains: ['production'], dataSources: {}, configErrors: [] },
  user: { id: 'u1', authMethod: 'dev', permissions: ['*'] },
  tools: [],
  suggestedQuestions: ['Which production jobs are delayed?'],
  checkedAt: new Date().toISOString(),
};

function sse(events: object[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const e of events) c.enqueue(enc.encode(`event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`));
      c.close();
    },
  });
}

const TABLES = [{ title: 'Delayed production jobs', columns: [{ key: 'job', label: 'Job' }], rows: [{ job: 'JOB-1001' }] }];
const CONV = '11111111-1111-4111-8111-111111111111';

describe('chat flow', () => {
  beforeEach(() => {
    queryClient.clear();
    useChat.getState().reset();
  });

  it('asks a suggested question and renders the streamed answer with a table', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (url.endsWith('/api/ai/status')) return json(status);
      if (url.includes('/api/ai/conversations/'))
        return json({
          id: CONV,
          title: 'Delayed',
          created_at: '',
          updated_at: '',
          messages: [
            { id: 'u', role: 'user', content: 'Which production jobs are delayed?', attachments: null, model: null, created_at: '' },
            { id: 'm1', role: 'assistant', content: 'There is **1** delayed job.', attachments: { tables: TABLES }, model: 'qwen2.5:7b', created_at: '' },
          ],
        });
      if (url.includes('/api/ai/conversations')) return json([]);
      if (url.endsWith('/api/ai/chat/stream')) {
        expect(JSON.parse(String(init?.body))).toMatchObject({ message: 'Which production jobs are delayed?' });
        return new Response(
          sse([
            { type: 'start', conversationId: CONV, userMessageId: 'u', model: 'qwen2.5:7b' },
            { type: 'tool_start', name: 'get_delayed_production_jobs', args: {} },
            { type: 'tool_end', name: 'get_delayed_production_jobs', ok: true, durationMs: 5 },
            {
              type: 'attachments',
              attachments: { tables: [{ title: 'Delayed production jobs', columns: [{ key: 'job', label: 'Job' }], rows: [{ job: 'JOB-1001' }] }] },
            },
            { type: 'token', text: 'There is **1** delayed job.' },
            {
              type: 'done',
              conversationId: CONV,
              messageId: 'm1',
              content: 'There is **1** delayed job.',
              attachments: { tables: [{ title: 'Delayed production jobs', columns: [{ key: 'job', label: 'Job' }], rows: [{ job: 'JOB-1001' }] }] },
              model: 'qwen2.5:7b',
              durationMs: 10,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>,
    );

    const suggestion = await screen.findByRole('button', { name: /Which production jobs are delayed\?/ });
    expect(await screen.findByText(/How can I help, Demo Industries/)).toBeInTheDocument();
    await userEvent.click(suggestion);

    expect(await screen.findByText('JOB-1001')).toBeInTheDocument();
    expect(screen.getByText(/delayed job\./)).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/c/${CONV}`));
    vi.unstubAllGlobals();
  });
});
