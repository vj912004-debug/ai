import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { promises as fs } from 'fs';
import { AddressInfo } from 'net';
import * as path from 'path';
import { Client } from 'pg';
import { Server } from 'http';
import { startMockOllama } from '../mocks/mock-ollama';

export interface E2EContext {
  app: INestApplication;
  admin: Client;
  ollama: Server;
  demoClientId: string;
  otherClientId: string;
  appDbUrl: string;
}

/**
 * Boots the real AppModule against a real PostgreSQL database (with RLS
 * enforced through the non-superuser erp_ai_app role) and a mock Ollama.
 * Requires TEST_DATABASE_URL (admin connection to an empty/disposable DB).
 */
export async function setupE2E(): Promise<E2EContext> {
  const adminUrl = process.env.TEST_DATABASE_URL!;
  const repo = path.resolve(__dirname, '../..');

  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await admin.query('GRANT ALL ON SCHEMA public TO public');

  const { migrate } = await import('../../backend/scripts/migrate');
  await migrate(adminUrl, () => undefined);
  await admin.query(await fs.readFile(path.join(repo, 'database/seeds/dev_sample_erp.sql'), 'utf8'));
  await admin.query(`ALTER ROLE erp_ai_app WITH LOGIN PASSWORD 'e2e_app_pw'`);

  const demo = JSON.parse(await fs.readFile(path.join(repo, 'database/clients/demo.client.json'), 'utf8'));
  const demoClientId = (
    await admin.query<{ id: string }>(`INSERT INTO ai_clients (slug, name, config) VALUES ('demo', $1, $2) RETURNING id`, [demo.name, demo.config])
  ).rows[0].id;
  // A second client with NO data connections - must never see the demo client's data.
  const otherClientId = (
    await admin.query<{ id: string }>(`INSERT INTO ai_clients (slug, name, config) VALUES ('other', 'Other Co', '{"currency":"USD"}') RETURNING id`)
  ).rows[0].id;

  const ollama = await startMockOllama(0);
  const port = (ollama.address() as AddressInfo).port;

  const u = new URL(adminUrl);
  u.username = 'erp_ai_app';
  u.password = 'e2e_app_pw';
  const appDbUrl = u.toString();

  Object.assign(process.env, {
    NODE_ENV: 'test',
    AUTH_MODE: 'mixed',
    DATABASE_URL: appDbUrl,
    DEMO_ERP_DATABASE_URL: appDbUrl,
    OLLAMA_BASE_URL: `http://127.0.0.1:${port}`,
    OLLAMA_CHAT_MODEL: 'qwen2.5:7b',
    SUPABASE_JWT_SECRET: 'e2e-supabase-jwt-secret-at-least-32-characters',
    ADMIN_API_KEY: 'e2e-admin-key-0123456789abcdef',
    STORAGE_DIR: path.join(repo, 'backend/storage-e2e'),
    RATE_LIMIT_MAX: '10000',
    RAG_MIN_SCORE: '0.1',
  });

  const { AppModule } = await import('../../backend/src/app.module');
  const { configureApp } = await import('../../backend/src/bootstrap');
  const { loadConfig } = await import('../../backend/src/config/configuration');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app, loadConfig());
  await app.init();
  return { app, admin, ollama, demoClientId, otherClientId, appDbUrl };
}

export async function teardownE2E(e: E2EContext | undefined): Promise<void> {
  if (!e) return;
  await e.app.close();
  await e.admin.end();
  await new Promise((r) => e.ollama.close(r));
  await fs.rm(process.env.STORAGE_DIR!, { recursive: true, force: true });
}
