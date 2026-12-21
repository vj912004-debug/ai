#!/usr/bin/env node
/**
 * Smoke test for a running deployment (development, client-local or cloud).
 *
 *   SMOKE_URL=http://localhost:3000 node tests/smoke/smoke.mjs
 *   SMOKE_URL=https://ai.example.com SMOKE_API_KEY=erpai_... node tests/smoke/smoke.mjs
 *
 * Read-only except for one chat message, which creates a conversation.
 */
const base = (process.env.SMOKE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const headers = { 'Content-Type': 'application/json' };
if (process.env.SMOKE_API_KEY) headers['x-api-key'] = process.env.SMOKE_API_KEY;
if (process.env.SMOKE_BEARER) headers.Authorization = `Bearer ${process.env.SMOKE_BEARER}`;
if (process.env.SMOKE_CLIENT_ID) headers['x-client-id'] = process.env.SMOKE_CLIENT_ID;
const question = process.env.SMOKE_QUESTION || 'Which production jobs are delayed?';

let failed = 0;
async function check(name, fn) {
  const t = Date.now();
  try {
    const detail = await fn();
    console.log(`✓ ${name} (${Date.now() - t} ms)${detail ? ` - ${detail}` : ''}`);
  } catch (err) {
    failed++;
    console.log(`✗ ${name}: ${err.message}`);
  }
}
async function call(path, init = {}) {
  const res = await fetch(base + path, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!res.ok) throw new Error(`${res.status} ${typeof body === 'object' ? body.message : text.slice(0, 200)}`);
  return body;
}

await check('health', async () => (await call('/api/health')).status);
let status;
await check('status', async () => {
  status = await call('/api/ai/status');
  if (status.status === 'offline') throw new Error('AI status is offline');
  return `${status.status}; model ${status.model.chatModel.name} ${status.model.chatModel.available ? 'installed' : 'MISSING'}; db ${status.database.ok ? 'ok' : 'DOWN'}; client ${status.client.slug}; ${status.tools.length} tools`;
});
await check('conversations', async () => `${(await call('/api/ai/conversations')).length} conversations`);
await check('streaming chat', async () => {
  const res = await fetch(`${base}/api/ai/chat/stream`, { method: 'POST', headers, body: JSON.stringify({ message: question }) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const text = await res.text();
  const events = [...text.matchAll(/^event: (\w+)/gm)].map((m) => m[1]);
  if (!events.includes('done')) throw new Error(`no "done" event (got ${events.join(', ')})`);
  const tools = events.filter((e) => e === 'tool_end').length;
  return `${events.length} events, ${tools} data lookup(s)`;
});
if (status?.user.permissions.some((p) => p === '*' || p === 'ai.reports')) {
  await check('report types', async () => `${(await call('/api/ai/reports/types')).length} report types`);
}
if (status?.user.permissions.some((p) => p === '*' || p.startsWith('ai.documents'))) {
  await check('documents', async () => `${(await call('/api/ai/documents')).length} documents`);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
