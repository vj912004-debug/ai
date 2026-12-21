/**
 * Minimal Server-Sent-Events parser for fetch() response bodies.
 * (EventSource cannot POST or send auth headers, so we parse the stream ourselves.)
 */
export interface SseMessage {
  event: string;
  data: string;
}

export function createSseParser(onMessage: (msg: SseMessage) => void) {
  let buffer = '';
  let event = 'message';
  let data: string[] = [];

  const dispatch = () => {
    if (data.length) onMessage({ event, data: data.join('\n') });
    event = 'message';
    data = [];
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      let idx: number;
      while ((idx = buffer.search(/\r?\n/)) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + (buffer[idx] === '\r' ? 2 : 1));
        if (line === '') {
          dispatch();
        } else if (line.startsWith(':')) {
          // comment / heartbeat
        } else {
          const colon = line.indexOf(':');
          const field = colon === -1 ? line : line.slice(0, colon);
          let value = colon === -1 ? '' : line.slice(colon + 1);
          if (value.startsWith(' ')) value = value.slice(1);
          if (field === 'event') event = value;
          else if (field === 'data') data.push(value);
        }
      }
    },
    end() {
      if (buffer.trim()) this.push('\n');
      dispatch();
    },
  };
}

export async function readSse(body: ReadableStream<Uint8Array>, onMessage: (msg: SseMessage) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser(onMessage);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.end();
}
