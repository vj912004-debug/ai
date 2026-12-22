import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { EntityName, Row } from '../canonical';
import { ResolvedMapping } from '../mapping';
import { RequestContext } from '../../common/types';
import { AggregateOptions, DataSource, Filter, MAX_QUERY_LIMIT, QueryOptions } from './datasource.interface';
import { applyAggregate, applyQuery } from './in-memory';

export interface SupabaseDataSourceConfig {
  type: 'supabase';
  label?: string;
  /** Env var names - the values are never stored in the database. */
  urlEnv: string;
  anonKeyEnv: string;
  schema?: string;
  /** Default true: queries run AS the end user so the client's RLS policies apply. */
  forwardUserJwt?: boolean;
}

/**
 * Reads a client's Supabase project through PostgREST using the END USER's
 * access token, so the client's own Row Level Security is preserved. Only
 * the anon key is used - never the service role key.
 */
export class SupabaseDataSource implements DataSource {
  readonly kind = 'supabase';

  constructor(
    readonly name: string,
    private readonly config: SupabaseDataSourceConfig,
    private readonly mappings: Map<EntityName, ResolvedMapping>,
    private readonly url: string,
    private readonly anonKey: string,
  ) {}

  supports(entity: EntityName): boolean {
    return this.mappings.has(entity);
  }

  describe(entity: EntityName): string {
    return `${this.config.label ?? this.name} › ${entity}`;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private client(ctx: RequestContext): SupabaseClient<any, any, any> {
    const forward = this.config.forwardUserJwt !== false;
    if (forward && !ctx.userJwt) {
      throw new Error('Supabase data source requires the end user access token (Authorization header)');
    }
    return createClient(this.url, this.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      db: { schema: this.config.schema ?? 'public' },
      global: forward ? { headers: { Authorization: `Bearer ${ctx.userJwt}` } } : undefined,
    });
  }

  private mapping(entity: EntityName): ResolvedMapping {
    const m = this.mappings.get(entity);
    if (!m) throw new Error(`Entity ${entity} is not mapped for data source ${this.name}`);
    return m;
  }

  private async fetch(ctx: RequestContext, entity: EntityName, filters: Filter[], limit: number): Promise<Row[]> {
    const mapping = this.mapping(entity);
    const select = mapping.fields
      .filter((f) => mapping.isAvailable(f))
      .map((f) => (mapping.column(f) === f ? f : `${f}:${mapping.column(f)}`))
      .join(',');
    if (!mapping.mapping.table) throw new Error(`Entity ${entity} has no "table" in its mapping`);
    let q = this.client(ctx).from(mapping.mapping.table).select(select);
    for (const sf of mapping.mapping.filter ?? []) q = q.eq(sf.column, sf.value);
    for (const f of filters) {
      const col = mapping.column(f.field);
      const vals = mapping.toPhysicalValues(f.field, f.value);
      switch (f.op) {
        case 'eq':
          q = vals.length > 1 ? q.in(col, vals) : q.eq(col, vals[0]);
          break;
        case 'neq':
          q = vals.length > 1 ? q.not(col, 'in', `(${vals.join(',')})`) : q.neq(col, vals[0]);
          break;
        case 'in':
          q = q.in(col, vals);
          break;
        case 'nin':
          q = q.not(col, 'in', `(${vals.map((v) => `"${String(v).replace(/"/g, '')}"`).join(',')})`);
          break;
        case 'lt':
          q = q.lt(col, f.value);
          break;
        case 'lte':
          q = q.lte(col, f.value);
          break;
        case 'gt':
          q = q.gt(col, f.value);
          break;
        case 'gte':
          q = q.gte(col, f.value);
          break;
        case 'ilike':
          q = q.ilike(col, `%${String(f.value ?? '').replace(/[%_]/g, '')}%`);
          break;
        case 'is_null':
          q = q.is(col, null);
          break;
        case 'not_null':
          q = q.not(col, 'is', null);
          break;
      }
    }
    const { data, error } = await q.limit(Math.min(limit, MAX_QUERY_LIMIT));
    if (error) throw new Error(`Supabase query failed: ${error.message}`);
    return ((data ?? []) as unknown as Row[]).map((r) => {
      const out: Row = {};
      for (const f of mapping.fields) out[f] = f in r ? mapping.toCanonicalValue(f, r[f]) : null;
      return out;
    });
  }

  async query(ctx: RequestContext, entity: EntityName, options: QueryOptions): Promise<Row[]> {
    // Push filters down; comparisons/sorting are applied in memory for portability.
    const rows = await this.fetch(ctx, entity, options.filters ?? [], options.fieldComparisons?.length ? MAX_QUERY_LIMIT : (options.orderBy?.length ? MAX_QUERY_LIMIT : options.limit ?? 500));
    return applyQuery(rows, { ...options, filters: [] });
  }

  async aggregate(ctx: RequestContext, entity: EntityName, options: AggregateOptions): Promise<Row[]> {
    const rows = await this.fetch(ctx, entity, options.filters ?? [], MAX_QUERY_LIMIT);
    return applyAggregate(rows, { ...options, filters: [] });
  }

  async ping(): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(`${this.url}/rest/v1/`, { headers: { apikey: this.anonKey } });
      return { ok: res.status < 500 };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
}
