import { LlmToolCall } from './llm.types';

/**
 * Incrementally removes <think>…</think> reasoning blocks (Qwen3 and other
 * reasoning models) and captures <tool_call>{json}</tool_call> blocks that
 * some model templates emit as plain text, so they never reach the user.
 */
export class ModelOutputFilter {
  private buffer = '';
  private mode: 'text' | 'think' | 'tool' = 'text';
  private toolBuffer = '';
  readonly toolCalls: LlmToolCall[] = [];

  private static readonly OPEN: Record<string, string> = { '<think>': 'think', '<tool_call>': 'tool' };
  private static readonly CLOSE: Record<string, string> = { think: '</think>', tool: '</tool_call>' };

  /** Feed a chunk; returns the text that is safe to show. */
  push(chunk: string): string {
    this.buffer += chunk;
    let out = '';
    for (;;) {
      if (this.mode === 'text') {
        const idx = this.findOpen();
        if (idx.pos === -1) {
          // Keep a tail that might be the start of a tag.
          const keep = this.partialTagTail(this.buffer);
          out += this.buffer.slice(0, this.buffer.length - keep);
          this.buffer = this.buffer.slice(this.buffer.length - keep);
          return out;
        }
        out += this.buffer.slice(0, idx.pos);
        this.buffer = this.buffer.slice(idx.pos + idx.tag.length);
        this.mode = ModelOutputFilter.OPEN[idx.tag] as 'think' | 'tool';
      } else {
        const close = ModelOutputFilter.CLOSE[this.mode];
        const pos = this.buffer.indexOf(close);
        if (pos === -1) {
          const keep = Math.min(this.buffer.length, close.length - 1);
          if (this.mode === 'tool') this.toolBuffer += this.buffer.slice(0, this.buffer.length - keep);
          this.buffer = this.buffer.slice(this.buffer.length - keep);
          return out;
        }
        if (this.mode === 'tool') {
          this.toolBuffer += this.buffer.slice(0, pos);
          this.captureTool(this.toolBuffer);
          this.toolBuffer = '';
        }
        this.buffer = this.buffer.slice(pos + close.length);
        this.mode = 'text';
      }
    }
  }

  /** Flush remaining text at the end of the stream. */
  flush(): string {
    if (this.mode === 'tool') {
      this.captureTool(this.toolBuffer + this.buffer);
      this.buffer = '';
      return '';
    }
    if (this.mode === 'think') {
      this.buffer = '';
      return '';
    }
    const rest = this.buffer;
    this.buffer = '';
    return rest;
  }

  private findOpen(): { pos: number; tag: string } {
    let best = { pos: -1, tag: '' };
    for (const tag of Object.keys(ModelOutputFilter.OPEN)) {
      const pos = this.buffer.indexOf(tag);
      if (pos !== -1 && (best.pos === -1 || pos < best.pos)) best = { pos, tag };
    }
    return best;
  }

  private partialTagTail(s: string): number {
    for (let len = Math.min(s.length, 11); len > 0; len--) {
      const tail = s.slice(s.length - len);
      if (Object.keys(ModelOutputFilter.OPEN).some((t) => t.startsWith(tail))) return len;
    }
    return 0;
  }

  private captureTool(raw: string): void {
    try {
      const parsed = JSON.parse(raw.trim()) as { name?: string; arguments?: unknown; parameters?: unknown };
      if (parsed.name) {
        let args = parsed.arguments ?? parsed.parameters ?? {};
        if (typeof args === 'string') args = JSON.parse(args);
        this.toolCalls.push({ name: parsed.name, arguments: (args ?? {}) as Record<string, unknown> });
      }
    } catch {
      /* malformed tool call text is dropped */
    }
  }
}

export function stripThinking(text: string): string {
  const f = new ModelOutputFilter();
  return (f.push(text) + f.flush()).trim();
}
