import request from 'supertest';
import { SignJWT } from 'jose';
import * as path from 'path';
import { Client } from 'pg';
import { E2EContext, setupE2E, teardownE2E } from './setup';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

run('ERP Personal AI API (e2e)', () => {
  let e: E2EContext;
  let fullKey: string;
  let limitedKey: string;
  let otherKey: string;
  const http = () => request(e.app.getHttpServer());

  beforeAll(async () => {
    e = await setupE2E();
    const admin = (p: string) => http().post(p).set('x-admin-key', process.env.ADMIN_API_KEY!);
    fullKey = (await admin(`/api/admin/clients/${e.demoClientId}/api-keys`).send({ name: 'full', permissions: ['*'] })).body.key;
    limitedKey = (await admin(`/api/admin/clients/${e.demoClientId}/api-keys`).send({ name: 'chat only', permissions: ['ai.chat', 'erp.production.read'] })).body.key;
    otherKey = (await admin(`/api/admin/clients/${e.otherClientId}/api-keys`).send({ name: 'other', permissions: ['*'] })).body.key;
  });

  afterAll(() => teardownE2E(e));

  describe('auth', () => {
    it('requires credentials outside dev mode', async () => {
      await http().get('/api/ai/status').expect(401);
      await http().get('/api/ai/status').set('x-api-key', 'epai_invalid_key_value_123456').expect(401);
    });

    it('protects the admin API', async () => {
      await http().get('/api/admin/clients').expect(401);
      await http().get('/api/admin/clients').set('x-admin-key', 'wrong').expect(401);
      const res = await http().get('/api/admin/clients').set('x-admin-key', process.env.ADMIN_API_KEY!).expect(200);
      expect(res.body.map((c: { slug: string }) => c.slug).sort()).toEqual(['demo', 'other']);
    });

    it('accepts Supabase JWTs for members only', async () => {
      const userId = '11111111-1111-1111-1111-111111111111';
      const token = await new SignJWT({ email: 'm@example.com', role: 'authenticated' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(userId)
        .setExpirationTime('1h')
        .sign(new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET));
      await http().get('/api/ai/status').set('Authorization', `Bearer ${token}`).set('x-client-id', 'demo').expect(403);
      await http()
        .post(`/api/admin/clients/${e.demoClientId}/users`)
        .set('x-admin-key', process.env.ADMIN_API_KEY!)
        .send({ userId, role: 'production' })
        .expect(201);
      const res = await http().get('/api/ai/status').set('Authorization', `Bearer ${token}`).set('x-client-id', 'demo').expect(200);
      expect(res.body.user.permissions).toContain('erp.production.read');
      expect(res.body.user.permissions).not.toContain('accounts.read');
    });
    it("accepts tokens from a client's own identity provider (embedded UI) without an API key", async () => {
      process.env.PORTAL_JWT_SECRET = 'portal-jwt-secret-for-e2e-at-least-32-chars';
      await http()
        .post('/api/admin/clients')
        .set('x-admin-key', process.env.ADMIN_API_KEY!)
        .send({ slug: 'portal', name: 'Portal Co', config: { jwt: { secretEnv: 'PORTAL_JWT_SECRET', roleClaim: 'app_metadata.role' } } })
        .expect(201);
      const sign = (secret: string) =>
        new SignJWT({ email: 'emp@portal.example', app_metadata: { role: 'production' } })
          .setProtectedHeader({ alg: 'HS256' })
          .setSubject('emp-42')
          .setExpirationTime('1h')
          .sign(new TextEncoder().encode(secret));
      const res = await http()
        .get('/api/ai/status')
        .set('Authorization', `Bearer ${await sign(process.env.PORTAL_JWT_SECRET)}`)
        .set('x-client-id', 'portal')
        .expect(200);
      expect(res.body.client.slug).toBe('portal');
      expect(res.body.user).toMatchObject({ id: 'emp-42', authMethod: 'jwt' });
      expect(res.body.user.permissions).toContain('erp.production.read');
      expect(res.body.user.permissions).not.toContain('crm.sales.read');
      // Wrong signature, or the same token presented for another client, is rejected.
      await http().get('/api/ai/status').set('Authorization', `Bearer ${await sign('x'.repeat(40))}`).set('x-client-id', 'portal').expect(401);
      await http().get('/api/ai/status').set('Authorization', `Bearer ${await sign(process.env.PORTAL_JWT_SECRET)}`).set('x-client-id', 'demo').expect(401);
    });
  });

  describe('status', () => {
    it('reports model, database and client domains', async () => {
      const res = await http().get('/api/ai/status').set('x-api-key', fullKey).expect(200);
      expect(res.body.status).toBe('ready');
      expect(res.body.database).toMatchObject({ ok: true, pgvector: true });
      expect(res.body.client.domains).toEqual(expect.arrayContaining(['production', 'inventory', 'sales', 'accounts']));
      expect(res.body.client.configErrors).toEqual([]);
      expect(res.body.tools.length).toBeGreaterThan(15);
    });
  });

  describe('chat', () => {
    it('answers ERP questions from live data with sources', async () => {
      const res = await http().post('/api/ai/chat').set('x-api-key', fullKey).send({ message: 'Which production jobs are delayed?' }).expect(200);
      expect(res.body.tools[0]).toMatchObject({ name: 'get_delayed_production_jobs', ok: true });
      expect(res.body.attachments.tables[0].rows.length).toBeGreaterThan(0);
      expect(res.body.attachments.sources[0].name).toContain('production_jobs');
      expect(res.body.attachments.sources[0].asOf).toBeTruthy();
      expect(res.body.answer).toContain('delayed production jobs');
    });

    it('maps client-specific columns (customer_master.cust_name -> customers.name)', async () => {
      // The mock model calls get_customer_purchase_history; the demo client maps
      // canonical "customers" onto its customer_master table with different column names.
      const res = await http().post('/api/ai/chat').set('x-api-key', fullKey).send({ message: 'Show me the purchase history of Apex Engineering please' }).expect(200);
      expect(res.body.tools[0]).toMatchObject({ name: 'get_customer_purchase_history', ok: true });
      expect(res.body.tools[0].summary).toMatch(/^Apex Engineering: \d+ orders/);
      expect(res.body.attachments.sources[0].name).toContain('customers');
    });

    it('streams Server-Sent Events', async () => {
      const res = await http()
        .post('/api/ai/chat/stream')
        .set('x-api-key', fullKey)
        .send({ message: 'Which materials are running low?' })
        .buffer(true)
        .parse((r, cb) => {
          let data = '';
          r.on('data', (c: Buffer) => (data += c.toString()));
          r.on('end', () => cb(null, data));
        })
        .expect(200);
      const text = res.body as string;
      expect(res.headers['content-type']).toContain('text/event-stream');
      for (const ev of ['start', 'tool_start', 'attachments', 'tool_end', 'token', 'done']) expect(text).toContain(`event: ${ev}`);
    });

    it('keeps conversation history private per user and client', async () => {
      const first = await http().post('/api/ai/chat').set('x-api-key', fullKey).set('x-user-id', 'alice').send({ message: 'Hello' }).expect(200);
      const id = first.body.conversationId;
      await http().post('/api/ai/chat').set('x-api-key', fullKey).set('x-user-id', 'alice').send({ message: 'Show this month sales', conversationId: id }).expect(200);
      const convo = await http().get(`/api/ai/conversations/${id}`).set('x-api-key', fullKey).set('x-user-id', 'alice').expect(200);
      expect(convo.body.messages).toHaveLength(4);
      await http().get(`/api/ai/conversations/${id}`).set('x-api-key', fullKey).set('x-user-id', 'bob').expect(403);
      await http().get(`/api/ai/conversations/${id}`).set('x-api-key', otherKey).set('x-user-id', 'alice').expect(404);
      const list = await http().get('/api/ai/conversations').set('x-api-key', fullKey).set('x-user-id', 'alice').expect(200);
      expect(list.body.map((c: { id: string }) => c.id)).toContain(id);
    });

    it('respects permissions: tools outside the key scope are not offered', async () => {
      const res = await http().post('/api/ai/chat').set('x-api-key', limitedKey).send({ message: 'Which customers have outstanding payments?' }).expect(200);
      expect(res.body.tools).toEqual([]);
      await http().post('/api/ai/reports').set('x-api-key', limitedKey).send({ type: 'production_daily', format: 'pdf' }).expect(403);
    });

    it('states clearly when a client has no data connection', async () => {
      const res = await http().post('/api/ai/chat').set('x-api-key', otherKey).send({ message: 'Which production jobs are delayed?' }).expect(200);
      expect(res.body.tools).toEqual([]);
      const status = await http().get('/api/ai/status').set('x-api-key', otherKey).expect(200);
      expect(status.body.client.domains).toEqual([]);
    });
  });

  describe('documents + RAG', () => {
    let sopId: string;

    it('uploads and indexes documents', async () => {
      const res = await http()
        .post('/api/ai/documents')
        .set('x-api-key', fullKey)
        .attach('file', path.resolve(__dirname, '../fixtures/sop-quality-inspection.md'))
        .field('category', 'sop')
        .expect(201);
      expect(res.body).toMatchObject({ status: 'ready', category: 'sop' });
      expect(res.body.chunk_count).toBeGreaterThan(0);
      sopId = res.body.id;
      const dup = await http().post('/api/ai/documents').set('x-api-key', fullKey).attach('file', path.resolve(__dirname, '../fixtures/sop-quality-inspection.md')).expect(201);
      expect(dup.body.duplicate).toBe(true);
    });

    it('rejects unsupported files', async () => {
      await http().post('/api/ai/documents').set('x-api-key', fullKey).attach('file', Buffer.from('MZ'), 'virus.exe').expect(400);
    });

    it('answers from documents with sources', async () => {
      const res = await http()
        .post('/api/ai/documents/query')
        .set('x-api-key', fullKey)
        .send({ question: 'What label is used when a critical dimension is out of tolerance?' })
        .expect(200);
      expect(res.body.sources[0]).toMatchObject({ documentId: sopId, type: 'document' });
    });

    it('extracts invoices from PDFs', async () => {
      const up = await http().post('/api/ai/documents').set('x-api-key', fullKey).attach('file', path.resolve(__dirname, '../fixtures/sample-invoice.pdf')).expect(201);
      expect(up.body.error ?? up.body.status).toBe('ready');
      const res = await http().post(`/api/ai/documents/${up.body.id}/extract-invoice`).set('x-api-key', fullKey).expect(200);
      expect(res.body.data).toMatchObject({ invoice_number: 'INV-2026-0042', total_amount: 59047.2 });
      const chat = await http().post('/api/ai/chat').set('x-api-key', fullKey).send({ message: 'Analyse this invoice', attachmentIds: [up.body.id] }).expect(200);
      expect(chat.body.tools[0]).toMatchObject({ name: 'analyze_invoice', ok: true });
    });

    it('isolates documents between clients', async () => {
      const res = await http().get('/api/ai/documents').set('x-api-key', otherKey).expect(200);
      expect(res.body).toEqual([]);
      await http().get(`/api/ai/documents/${sopId}`).set('x-api-key', otherKey).expect(404);
    });
  });

  describe('reports', () => {
    it.each(['pdf', 'xlsx'])('generates a %s report and serves it via a signed link', async (format) => {
      const res = await http().post('/api/ai/reports').set('x-api-key', fullKey).send({ type: 'production_daily', format }).expect(201);
      expect(res.body.filename).toMatch(new RegExp(`\\.${format}$`));
      const file = await http().get(res.body.downloadUrl).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      expect((file.body as Buffer).length).toBeGreaterThan(1000);
      await http().get(res.body.downloadUrl.replace(/token=.*/, 'token=bad.token')).expect(401);
    });

    it('rejects unknown report types', async () => {
      await http().post('/api/ai/reports').set('x-api-key', fullKey).send({ type: 'nope', format: 'pdf' }).expect(400);
    });
  });

  describe('approvals + audit', () => {
    it('requires a second person to approve proposed changes', async () => {
      const p = await http().post('/api/ai/actions').set('x-api-key', fullKey).set('x-user-id', 'alice').send({ actionType: 'update_job_status', description: 'Mark JOB-00070 completed' }).expect(201);
      await http().post(`/api/ai/actions/${p.body.id}/approve`).set('x-api-key', fullKey).set('x-user-id', 'alice').send({}).expect(400);
      const ok = await http().post(`/api/ai/actions/${p.body.id}/approve`).set('x-api-key', fullKey).set('x-user-id', 'bob').send({ note: 'ok' }).expect(201);
      expect(ok.body.status).toBe('approved');
    });

    it('records AI activity', async () => {
      const res = await http().get('/api/ai/activity').set('x-api-key', fullKey).expect(200);
      const actions = new Set(res.body.map((r: { action: string }) => r.action));
      for (const a of ['chat', 'tool.call', 'documents.upload', 'report.generate']) expect(actions).toContain(a);
    });
  });

  describe('database row level security', () => {
    it('hides tenant rows when no client context is set', async () => {
      const db = new Client({ connectionString: e.appDbUrl });
      await db.connect();
      try {
        expect((await db.query('SELECT count(*)::int AS n FROM ai_conversations')).rows[0].n).toBe(0);
        await db.query('BEGIN');
        await db.query(`SELECT set_config('app.client_id', $1, true)`, [e.demoClientId]);
        expect((await db.query('SELECT count(*)::int AS n FROM ai_conversations')).rows[0].n).toBeGreaterThan(0);
        await expect(
          db.query(`INSERT INTO ai_conversations (client_id, user_id) VALUES ($1, 'x')`, [e.otherClientId]),
        ).rejects.toThrow(/row-level security/);
        await db.query('ROLLBACK');
      } finally {
        await db.end();
      }
    });
  });
});
