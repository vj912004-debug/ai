/**
 * Example: a client portal's backend (Express) exposing the assistant to its own
 * signed-in users. The API key stays on the server; the employee's identity and
 * token are forwarded so the engine applies their permissions and the client's RLS.
 *
 *   ERP_AI_URL=https://ai.example.com ERP_AI_KEY=erpai_... npx tsx portal-proxy.ts
 */
import express, { type Request, type Response, type NextFunction } from 'express';

const app = express();
app.use(express.json({ limit: '1mb' }));

const AI_URL = process.env.ERP_AI_URL ?? 'http://localhost:3000';
const AI_KEY = process.env.ERP_AI_KEY ?? '';

// Replace with the portal's real session middleware.
function requireLogin(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer /, '');
  if (!token) return res.status(401).json({ message: 'Sign in first' });
  (req as Request & { accessToken: string }).accessToken = token;
  next();
}

function aiHeaders(req: Request): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-key': AI_KEY,
    // Option 1 (recommended): forward the employee's JWT; the engine verifies it with the client's `jwt` config.
    Authorization: `Bearer ${(req as Request & { accessToken: string }).accessToken}`,
    // Option 2 (no JWTs): assert the user instead:
    //   'x-user-id': user.id, 'x-user-roles': user.role,
  };
}

// Streaming chat: pipe Server-Sent Events through without buffering.
app.post('/assistant/chat/stream', requireLogin, async (req, res) => {
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  const upstream = await fetch(`${AI_URL}/api/ai/chat/stream`, {
    method: 'POST',
    headers: aiHeaders(req),
    body: JSON.stringify({ message: req.body.message, conversationId: req.body.conversationId }),
    signal: controller.signal,
  });
  res.status(upstream.status);
  res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  try {
    for await (const chunk of upstream.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
  } catch {
    /* client went away */
  }
  res.end();
});

// Simple JSON proxies for history and reports.
app.get('/assistant/conversations', requireLogin, async (req, res) => {
  const r = await fetch(`${AI_URL}/api/ai/conversations`, { headers: aiHeaders(req) });
  res.status(r.status).json(await r.json());
});

app.post('/assistant/reports', requireLogin, async (req, res) => {
  const r = await fetch(`${AI_URL}/api/ai/reports`, { method: 'POST', headers: aiHeaders(req), body: JSON.stringify(req.body) });
  const body = await r.json();
  // downloadUrl is a signed, expiring link relative to the AI server.
  if (body.downloadUrl) body.downloadUrl = `${AI_URL}${body.downloadUrl}`;
  res.status(r.status).json(body);
});

app.listen(4000, () => console.log('portal proxy on http://localhost:4000'));
