import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { ClientConfig, ClientRecord } from './client-config';

export interface ApiKeyRecord {
  id: string;
  client_id: string;
  name: string;
  permissions: string[];
  expires_at: string | null;
  revoked_at: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** Client (tenant) registry: lookup, API keys and memberships. */
@Injectable()
export class ClientsService {
  private readonly cache = new Map<string, { record: ClientRecord; at: number }>();
  private readonly ttlMs = 30_000;

  constructor(private readonly db: DatabaseService) {}

  private remember(record: ClientRecord): ClientRecord {
    const entry = { record, at: Date.now() };
    this.cache.set(record.id, entry);
    this.cache.set(`slug:${record.slug}`, entry);
    return record;
  }

  invalidate(): void {
    this.cache.clear();
  }

  async find(idOrSlug: string): Promise<ClientRecord | null> {
    const key = UUID.test(idOrSlug) ? idOrSlug : `slug:${idOrSlug}`;
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < this.ttlMs) return cached.record;
    const rows = await this.db.query<ClientRecord>(
      `SELECT id, slug, name, status, config FROM ai_clients WHERE ${UUID.test(idOrSlug) ? 'id = $1' : 'slug = $1'}`,
      [idOrSlug],
    );
    return rows[0] ? this.remember(rows[0]) : null;
  }

  async get(idOrSlug: string): Promise<ClientRecord> {
    const client = await this.find(idOrSlug);
    if (!client) throw new NotFoundException(`Client "${idOrSlug}" not found`);
    return client;
  }

  async list(): Promise<(ClientRecord & { created_at: string })[]> {
    return this.db.query(`SELECT id, slug, name, status, config, created_at FROM ai_clients ORDER BY name`);
  }

  async create(slug: string, name: string, config: ClientConfig): Promise<ClientRecord> {
    const rows = await this.db.query<ClientRecord>(
      `INSERT INTO ai_clients (slug, name, config) VALUES ($1, $2, $3) RETURNING id, slug, name, status, config`,
      [slug, name, JSON.stringify(config)],
    );
    return this.remember(rows[0]);
  }

  async update(id: string, patch: { name?: string; status?: string; config?: ClientConfig }): Promise<ClientRecord> {
    const rows = await this.db.query<ClientRecord>(
      `UPDATE ai_clients SET
         name = COALESCE($2, name),
         status = COALESCE($3, status),
         config = COALESCE($4::jsonb, config),
         updated_at = now()
       WHERE id = $1 RETURNING id, slug, name, status, config`,
      [id, patch.name ?? null, patch.status ?? null, patch.config ? JSON.stringify(patch.config) : null],
    );
    if (!rows[0]) throw new NotFoundException('Client not found');
    this.invalidate();
    return this.remember(rows[0]);
  }

  /** Creates an API key; the plain key is returned ONCE and never stored. */
  async createApiKey(clientId: string, name: string, permissions: string[], expiresAt?: string): Promise<{ id: string; key: string; prefix: string }> {
    const key = `epai_${randomBytes(24).toString('base64url')}`;
    const prefix = key.slice(0, 12);
    const rows = await this.db.query<{ id: string }>(
      `INSERT INTO ai_client_api_keys (client_id, name, key_prefix, key_hash, permissions, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [clientId, name, prefix, hashApiKey(key), permissions, expiresAt ?? null],
    );
    return { id: rows[0].id, key, prefix };
  }

  async listApiKeys(clientId: string) {
    return this.db.query(
      `SELECT id, name, key_prefix, permissions, created_at, last_used_at, expires_at, revoked_at
       FROM ai_client_api_keys WHERE client_id = $1 ORDER BY created_at DESC`,
      [clientId],
    );
  }

  async revokeApiKey(clientId: string, keyId: string): Promise<void> {
    await this.db.query(`UPDATE ai_client_api_keys SET revoked_at = now() WHERE id = $1 AND client_id = $2`, [keyId, clientId]);
  }

  async verifyApiKey(key: string): Promise<{ client: ClientRecord; apiKey: ApiKeyRecord } | null> {
    if (!key.startsWith('epai_') || key.length < 20 || key.length > 200) return null;
    const rows = await this.db.query<ApiKeyRecord>(
      `SELECT id, client_id, name, permissions, expires_at, revoked_at FROM ai_client_api_keys WHERE key_hash = $1`,
      [hashApiKey(key)],
    );
    const apiKey = rows[0];
    if (!apiKey || apiKey.revoked_at) return null;
    if (apiKey.expires_at && new Date(apiKey.expires_at).getTime() < Date.now()) return null;
    const client = await this.find(apiKey.client_id);
    if (!client || client.status !== 'active') return null;
    void this.db.query(`UPDATE ai_client_api_keys SET last_used_at = now() WHERE id = $1`, [apiKey.id]).catch(() => undefined);
    return { client, apiKey };
  }

  async getMembership(clientId: string, userId: string): Promise<{ role: string; permissions: string[] } | null> {
    const rows = await this.db.query<{ role: string; permissions: string[] }>(
      `SELECT role, permissions FROM ai_client_users WHERE client_id = $1 AND user_id::text = $2`,
      [clientId, userId],
    );
    return rows[0] ?? null;
  }

  async listMembershipsForUser(userId: string): Promise<{ client_id: string; slug: string; name: string; role: string }[]> {
    return this.db.query(
      `SELECT u.client_id, c.slug, c.name, u.role FROM ai_client_users u JOIN ai_clients c ON c.id = u.client_id
       WHERE u.user_id::text = $1 AND c.status = 'active' ORDER BY c.name`,
      [userId],
    );
  }

  async upsertMember(clientId: string, userId: string, role: string, permissions: string[], email?: string): Promise<void> {
    await this.db.query(
      `INSERT INTO ai_client_users (client_id, user_id, role, permissions, email) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (client_id, user_id) DO UPDATE SET role = EXCLUDED.role, permissions = EXCLUDED.permissions, email = EXCLUDED.email`,
      [clientId, userId, role, permissions, email ?? null],
    );
  }

  async removeMember(clientId: string, userId: string): Promise<void> {
    await this.db.query(`DELETE FROM ai_client_users WHERE client_id = $1 AND user_id::text = $2`, [clientId, userId]);
  }
}
