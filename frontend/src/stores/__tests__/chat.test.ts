import { applyChatEvent, type UiMessage } from '../chat';

const base: UiMessage = { id: 'a-1', role: 'assistant', content: '', attachments: {}, createdAt: '', streaming: true, tools: [] };

describe('applyChatEvent', () => {
  it('builds an assistant message from a stream of events', () => {
    let m = base;
    m = applyChatEvent(m, { type: 'start', conversationId: 'c', userMessageId: 'u', model: 'qwen2.5:7b' });
    m = applyChatEvent(m, { type: 'tool_start', name: 'get_delayed_production_jobs', args: {} });
    expect(m.tools).toEqual([{ name: 'get_delayed_production_jobs', status: 'running' }]);
    m = applyChatEvent(m, { type: 'tool_end', name: 'get_delayed_production_jobs', ok: true, summary: '3 delayed', durationMs: 12 });
    m = applyChatEvent(m, {
      type: 'attachments',
      attachments: { tables: [{ title: 'Delayed', columns: [], rows: [] }], sources: [{ type: 'erp', name: 'Production', asOf: 'now' }] },
    });
    m = applyChatEvent(m, { type: 'token', text: 'Three jobs ' });
    m = applyChatEvent(m, { type: 'token', text: 'are delayed.' });
    expect(m.content).toBe('Three jobs are delayed.');
    expect(m.tools?.[0]).toMatchObject({ status: 'ok', summary: '3 delayed', durationMs: 12 });
    expect(m.attachments.tables).toHaveLength(1);
    m = applyChatEvent(m, { type: 'done', conversationId: 'c', messageId: 'srv-1', content: 'Three jobs are delayed.', attachments: m.attachments, model: 'qwen2.5:7b', durationMs: 900 });
    expect(m).toMatchObject({ id: 'srv-1', streaming: false, durationMs: 900, model: 'qwen2.5:7b' });
  });

  it('marks failed tools and stream errors', () => {
    let m = applyChatEvent(base, { type: 'tool_end', name: 'x', ok: false, error: 'denied', durationMs: 1 });
    expect(m.tools?.[0]).toMatchObject({ status: 'error', error: 'denied' });
    m = applyChatEvent(m, { type: 'error', message: 'boom' });
    expect(m).toMatchObject({ error: 'boom', streaming: false });
  });
});
