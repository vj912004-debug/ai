import { createSseParser, readSse, type SseMessage } from '../sse';

describe('SSE parser', () => {
  it('parses events split across chunks and ignores heartbeats', () => {
    const out: SseMessage[] = [];
    const p = createSseParser((m) => out.push(m));
    p.push('event: token\ndata: {"type":"tok');
    p.push('en","text":"Hi"}\n\n: ping\n\n');
    p.push('event: done\r\ndata: {"type":"done"}\r\n\r\n');
    p.end();
    expect(out).toEqual([
      { event: 'token', data: '{"type":"token","text":"Hi"}' },
      { event: 'done', data: '{"type":"done"}' },
    ]);
  });

  it('joins multi-line data and flushes a final event without a blank line', () => {
    const out: SseMessage[] = [];
    const p = createSseParser((m) => out.push(m));
    p.push('data: line1\ndata: line2\n\ndata: tail');
    p.end();
    expect(out).toEqual([
      { event: 'message', data: 'line1\nline2' },
      { event: 'message', data: 'tail' },
    ]);
  });

  it('reads a ReadableStream body', async () => {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode('event: a\ndata: 1\n\n'));
        c.enqueue(enc.encode('event: b\ndata: 2\n\n'));
        c.close();
      },
    });
    const out: SseMessage[] = [];
    await readSse(body, (m) => out.push(m));
    expect(out.map((m) => m.event)).toEqual(['a', 'b']);
  });
});
