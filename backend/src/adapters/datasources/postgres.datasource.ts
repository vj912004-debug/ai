import { Logger } from '@nestjs/common';
import { Pool } from 'pg';
import '../../database/pg-types';
import { EntityName, Row } from '../canonical';
import { ResolvedMapping, assertIdentifier } from '../mapping';
import { RequestContext } from '../../common/types';
import { AggregateOptions, DataSource, QueryOptions } from './datasource.interface';
import { SqlBuilder } from './sql-builder';

export interface PostgresDataSourceConfig {
  type: 'postgres';
  label?: string;
  /** Name of the env var holding the connection string (secrets never live in the DB). */
  connectionStringEnv?: string;
  schema?: string;
  ssl?: boolean;
  poolMax?: number;
  statementTimeoutMs?: number;
  /**
   * Supabase-style RLS emulation for direct connections: switch to `role`
   * and expose the end user's JWT claims as request.jwt.claims so policies
   * using auth.uid() / auth.jwt() keep working.
   */
  rls?: { role: string; requireUserJwt?: boolean };
}

/** Read-only PostgreSQL data source driven by the client's entity mapping. */
export class PostgresDataSource implements DataSource {
  readonly kind = 'postgres';
  private readonly logger = new Logger(PostgresDataSource.name);
  private readonly pool: Pool;

  constructor(
    readonly name: string,
    private readonly config: PostgresDataSourceConfig,
    private readonly mappings: Map<EntityName, ResolvedMapping>,
    connectionString: string,
  ) {
    if (config.schema) assertIdentifier(config.schema, 'schema');
    if (config.rls?.role) assertIdentifier(config.rls.role, 'role');
    this.pool = new Pool({
      connectionString,
      max: config.poolMax ?? 5,
      ssl: config.ssl ? { rejectUnauthorized: false } : undefined,
      application_name: 'erp-personal-ai-adapter',
    });
    this.pool.on('error', (err) => this.logger.warn(`[${name}] idle client error: ${err.message}`));
  }

  supports(entity: EntityName): boolean {
    return this.mappings.has(entity);
  }

  describe(entity: EntityName): string {
    return `${this.config.label ?? this.name} › ${entity}`;
  }

  private mapping(entity: EntityName): ResolvedMapping {
    const m = this.mappings.get(entity);
    if (!m) throw new Error(`Entity ${entity} is not mapped for data source ${this.name}`);
    return m;
  }

  private async run(ctx: RequestContext, text: string, values: unknown[]): Promise<Row[]> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN TRANSACTION READ ONLY');
      await client.query(`SELECT set_config('statement_timeout', $1, true)`, [
        String(this.config.statementTimeoutMs ?? 15000),
      ]);
      if (this.config.rls) {
        if (this.config.rls.requireUserJwt && !ctx.userClaims) {
          throw new Error('This data source requires an authenticated end user');
        }
        await client.query(`SET LOCAL ROLE "${this.config.rls.role}"`);
        await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(ctx.userClaims ?? {})]);
        await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [ctx.userId ?? '']);
      }
      const res = await client.query(text, values);
      await client.query('COMMIT');
      return res.rows;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async query(ctx: RequestContext, entity: EntityName, options: QueryOptions): Promise<Row[]> {
    const mapping = this.mapping(entity);
    const q = new SqlBuilder(mapping, this.config.schema).select(options);
    const rows = await this.run(ctx, q.text, q.values);
    // Columns are already aliased to canonical names; translate value codes.
    return rows.map((r) => {
      const out: Row = {};
      for (const [k, v] of Object.entries(r)) out[k] = mapping.toCanonicalValue(k, v);
      return out;
    });
  }

  async aggregate(ctx: RequestContext, entity: EntityName, options: AggregateOptions): Promise<Row[]> {
    const mapping = this.mapping(entity);
    const q = new SqlBuilder(mapping, this.config.schema).aggregate(options);
    const rows = await this.run(ctx, q.text, q.values);
    return rows.map((r) => {
      const out: Row = {};
      for (const [k, v] of Object.entries(r)) {
        out[k] = options.groupBy.includes(k) ? mapping.toCanonicalValue(k, v) : v === null ? 0 : Number(v);
      }
      return out;
    });
  }

  async ping(): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.pool.query('SELECT 1');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
