/**
 * Applies database/migrations/*.sql in order, once each.
 * Uses DATABASE_ADMIN_URL if set (needs DDL rights), else DATABASE_URL.
 *   npm run db:migrate
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import { findRepoDir, loadEnv } from './env';

export async function migrate(connectionString: string, log = console.log): Promise<string[]> {
  const dir = findRepoDir('database', 'migrations');
  const client = new Client({ connectionString, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS ai_schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    await client.query(`SELECT pg_advisory_lock(727274)`);
    const done = new Set((await client.query<{ name: string }>(`SELECT name FROM ai_schema_migrations`)).rows.map((r) => r.name));
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await fs.readFile(path.join(dir, file), 'utf8');
      log(`→ applying ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(`INSERT INTO ai_schema_migrations (name) VALUES ($1)`, [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }
    log(applied.length ? `✓ applied ${applied.length} migration(s)` : '✓ database is up to date');
    return applied;
  } finally {
    await client.query(`SELECT pg_advisory_unlock(727274)`).catch(() => undefined);
    await client.end();
  }
}

if (require.main === module) {
  loadEnv();
  const url = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error('Set DATABASE_URL (or DATABASE_ADMIN_URL)');
    process.exit(1);
  }
  migrate(url).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
