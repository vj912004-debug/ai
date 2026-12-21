import './pg-types';
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResultRow } from 'pg';
import { APP_CONFIG, AppConfig } from '../config/configuration';

/**
 * Engine database access (conversations, documents, embeddings, logs).
 * Tenant-scoped work MUST go through `withTenant`, which sets
 * `app.client_id` for the transaction so Postgres Row Level Security
 * policies (see database/migrations) isolate every client's rows.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = new Pool({
      connectionString: config.database.url,
      max: config.database.poolMax,
      ssl: config.database.ssl ? { rejectUnauthorized: false } : undefined,
      application_name: 'erp-personal-ai',
    });
    this.pool.on('error', (err) => this.logger.error(`Idle database client error: ${err.message}`));
  }

  /** Query outside of tenant scope - only for engine-level tables (clients, api keys). */
  async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.pool.query<T>(sql, params);
    return res.rows;
  }

  /** Runs `fn` in a transaction with RLS tenant context set. */
  async withTenant<T>(clientId: string, fn: (q: TenantQuery) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.client_id', $1, true)`, [clientId]);
      const result = await fn(new TenantQuery(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<{ ok: boolean; latencyMs: number; pgvector: boolean; error?: string }> {
    const start = Date.now();
    try {
      const rows = await this.query<{ installed: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS installed`,
      );
      return { ok: true, latencyMs: Date.now() - start, pgvector: rows[0]?.installed ?? false };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - start, pgvector: false, error: (err as Error).message };
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}

export class TenantQuery {
  constructor(private readonly client: PoolClient) {}

  async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.client.query<T>(sql, params);
    return res.rows;
  }

  async one<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }
}
