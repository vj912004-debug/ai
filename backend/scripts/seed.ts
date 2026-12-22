/**
 * DEVELOPMENT ONLY: loads the fictional sample ERP (schema sample_erp) and
 * registers the "demo" client. Refuses to run with NODE_ENV=production.
 *   npm run db:seed
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import { findRepoDir, loadEnv } from './env';
import { issueApiKey, upsertClient } from './provision';

async function main(): Promise<void> {
  loadEnv();
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to load sample data with NODE_ENV=production');
  }
  const url = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL');
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    const sql = await fs.readFile(path.join(findRepoDir('database', 'seeds'), 'dev_sample_erp.sql'), 'utf8');
    console.log('→ loading sample ERP data (schema sample_erp)…');
    await db.query(sql);
    const demo = JSON.parse(await fs.readFile(path.join(findRepoDir('database', 'clients'), 'demo.client.json'), 'utf8'));
    const id = await upsertClient(db, demo.slug, demo.name, demo.config);
    console.log(`✓ demo client "${demo.slug}" (${id})`);
    if (process.argv.includes('--api-key')) {
      const key = await issueApiKey(db, id, 'dev key', ['*']);
      console.log(`✓ API key (shown once): ${key}`);
    }
    if (!process.env.DEMO_ERP_DATABASE_URL) {
      console.log('ℹ Set DEMO_ERP_DATABASE_URL in .env (usually the same as DATABASE_URL) so the demo adapter can connect.');
    }
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
