import { createHash, randomBytes } from 'crypto';
import { Client } from 'pg';

/** Shared by seed + create-client scripts: upsert a client and optionally issue an API key. */
export async function upsertClient(db: Client, slug: string, name: string, config: unknown): Promise<string> {
  const res = await db.query<{ id: string }>(
    `INSERT INTO ai_clients (slug, name, config) VALUES ($1, $2, $3)
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, config = EXCLUDED.config, updated_at = now()
     RETURNING id`,
    [slug, name, JSON.stringify(config)],
  );
  return res.rows[0].id;
}

export async function issueApiKey(db: Client, clientId: string, name: string, permissions: string[]): Promise<string> {
  const key = `epai_${randomBytes(24).toString('base64url')}`;
  await db.query(
    `INSERT INTO ai_client_api_keys (client_id, name, key_prefix, key_hash, permissions) VALUES ($1, $2, $3, $4, $5)`,
    [clientId, name, key.slice(0, 12), createHash('sha256').update(key).digest('hex'), permissions],
  );
  return key;
}
