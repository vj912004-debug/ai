/**
 * Minimal Ollama-compatible mock server for automated tests and for trying
 * the UI without downloading a model. It implements /api/tags, /api/ps,
 * /api/version, /api/chat (stream + non-stream, tool calls) and /api/embed.
 *
 * It is NOT an AI: it picks a tool by keyword and echoes tool summaries.
 *   npx ts-node ../tests/mocks/mock-ollama.ts   (listens on :11435)
 */
import { createServer, IncomingMessage, Server, ServerResponse } from 'http';

interface Msg {
  role: string;
  content: string;
  tool_calls?: unknown[];
  tool_name?: string;
}

const KEYWORD_TOOLS: [RegExp, string, Record<string, unknown>][] = [
  [/delay/i, 'get_delayed_production_jobs', {}],
  [/low|shortage/i, 'get_low_stock_materials', {}],
  [/outstanding|payment/i, 'get_outstanding_payments', {}],
  [/sales/i, 'get_sales_summary', { period: 'this_month' }],
  [/engineer/i, 'get_engineer_performance', { period: 'this_month' }],
  [/sop|procedure|policy/i, 'search_documents', { query: 'procedure' }],
];

export function embedText(text: string, dims = 768): number[] {
  // Deterministic bag-of-words hashing embedding (normalised), good enough for tests.
  const v = new Array(dims).fill(0);
  for (const word of text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    let h = 2166136261;
    for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 16777619);
    v[Math.abs(h) % dims] += 1;
  }
  const norm = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1;
  return v.map((x) => x / norm);
}

export function reply(messages: Msg[], tools: { function: { name: string } }[] | undefined): { content: string; tool_calls?: unknown[] } {
  const last = messages[messages.length - 1];
  const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
  const toolResults = messages.slice(lastUserIdx + 1).filter((m) => m.role === 'tool');
  if (last.role === 'user' && tools?.length && toolResults.length === 0) {
    const names = new Set(tools.map((t) => t.function.name));
    const history = /purchase history of ([a-z ]+?)(?: please)?[?.]?$/i.exec(last.content);
    if (history && names.has('get_customer_purchase_history')) {
      return { content: '', tool_calls: [{ function: { name: 'get_customer_purchase_history', arguments: { customer: history[1] } } }] };
    }
    for (const [re, name, args] of KEYWORD_TOOLS) {
      if (re.test(last.content) && names.has(name)) return { content: '', tool_calls: [{ function: { name, arguments: args } }] };
    }
  }
  if (toolResults.length) {
    const summaries = toolResults.map((t) => {
      try {
        const parsed = JSON.parse(t.content) as { ok: boolean; summary?: string; error?: string };
        return parsed.ok ? parsed.summary : `Unavailable: ${parsed.error}`;
      } catch {
        return 'tool result';
      }
    });
    return { content: `**Analysis** (mock model)\n\n${summaries.map((s) => `- ${s}`).join('\n')}\n\nData is shown in the tables below.` };
  }
  return { content: `Mock answer to: ${messages[lastUserIdx]?.content ?? ''}` };
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export function startMockOllama(port = 11435, opts: { chatModel?: string; embedModel?: string } = {}): Promise<Server> {
  const chatModel = opts.chatModel ?? 'qwen2.5:7b';
  const embedModel = opts.embedModel ?? 'nomic-embed-text';
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (req.url === '/api/tags') {
        res.end(JSON.stringify({ models: [{ name: chatModel, size: 4.7e9, details: { parameter_size: '7.6B', quantization_level: 'Q4_K_M' } }, { name: `${embedModel}:latest` }] }));
        return;
      }
      if (req.url === '/api/ps') return void res.end(JSON.stringify({ models: [{ name: chatModel }] }));
      if (req.url === '/api/version') return void res.end(JSON.stringify({ version: '0.0.0-mock' }));
      if (req.url === '/api/embed') {
        const b = await body(req);
        const input = Array.isArray(b.input) ? (b.input as string[]) : [String(b.input)];
        return void res.end(JSON.stringify({ embeddings: input.map((t) => embedText(t)) }));
      }
      if (req.url === '/api/chat') {
        const b = await body(req);
        const messages = b.messages as Msg[];
        if (b.format) {
          return void res.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify({ invoice_number: null, total_amount: null, line_items: [] }) }, done: true }));
        }
        const out = reply(messages, b.tools as { function: { name: string } }[] | undefined);
        if (b.stream === false) {
          return void res.end(JSON.stringify({ message: { role: 'assistant', ...out }, done: true, eval_count: 10 }));
        }
        res.setHeader('Content-Type', 'application/x-ndjson');
        if (out.tool_calls) {
          res.write(JSON.stringify({ message: { role: 'assistant', content: '', tool_calls: out.tool_calls }, done: false }) + '\n');
        } else {
          for (const piece of out.content.match(/.{1,12}/gs) ?? []) {
            res.write(JSON.stringify({ message: { role: 'assistant', content: piece }, done: false }) + '\n');
          }
        }
        res.end(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true, eval_count: 10, prompt_eval_count: 100 }) + '\n');
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'not found' }));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (require.main === module) {
  const port = Number(process.env.MOCK_OLLAMA_PORT ?? 11435);
  void startMockOllama(port).then(() => console.log(`Mock Ollama listening on http://127.0.0.1:${port}`));
}
