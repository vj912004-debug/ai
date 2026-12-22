import { EntityName, Row } from '../canonical';
import { ResolvedMapping } from '../mapping';
import { RequestContext } from '../../common/types';
import { AggregateOptions, DataSource, Filter, MAX_QUERY_LIMIT, QueryOptions } from './datasource.interface';
import { applyAggregate, applyQuery } from './in-memory';

export interface RestDataSourceConfig {
  type: 'rest';
  label?: string;
  baseUrl: string;
  /** Static headers; values may reference env vars: { "X-Api-Key": { "env": "ACME_ERP_KEY" } }. */
  headers?: Record<string, string | { env: string }>;
  /** Forward the end user's bearer token so the client's API enforces its own permissions. */
  forwardUserJwt?: boolean;
  timeoutMs?: number;
}

function getPath(obj: unknown, path?: string): unknown {
  if (!path) return obj;
  return path.split('.').reduce<unknown>((acc, key) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined), obj);
}

/**
 * Reads canonical entities from a client's existing REST API (GET only).
 * Filters listed in `filterParams` are pushed down as query parameters; the
 * rest of the semantics are applied in memory.
 */
export class RestDataSource implements DataSource {
  readonly kind = 'rest';

  constructor(
    readonly name: string,
    private readonly config: RestDataSourceConfig,
    private readonly mappings: Map<EntityName, ResolvedMapping>,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    const url = new URL(config.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('REST data source baseUrl must be http(s)');
  }

  supports(entity: EntityName): boolean {
    return this.mappings.has(entity);
  }

  describe(entity: EntityName): string {
    return `${this.config.label ?? this.name} › ${entity}`;
  }

  private headers(ctx: RequestContext): Record<string, string> {
    const h: Record<string, string> = { Accept: 'application/json' };
    for (const [k, v] of Object.entries(this.config.headers ?? {})) {
      const value = typeof v === 'string' ? v : this.env[v.env];
      if (value) h[k] = value;
    }
    if (this.config.forwardUserJwt && ctx.userJwt) h.Authorization = `Bearer ${ctx.userJwt}`;
    return h;
  }

  private async fetchRows(ctx: RequestContext, entity: EntityName, filters: Filter[]): Promise<{ rows: Row[]; remaining: Filter[] }> {
    const mapping = this.mappings.get(entity);
    if (!mapping?.mapping.path) throw new Error(`Entity ${entity} has no REST "path" in data source ${this.name}`);
    const url = new URL(this.config.baseUrl.replace(/\/$/, '') + '/' + mapping.mapping.path.replace(/^\//, ''));
    const remaining: Filter[] = [];
    for (const f of filters) {
      const param = mapping.mapping.filterParams?.[`${f.field}:${f.op}`];
      if (param && f.value !== undefined && !Array.isArray(f.value)) url.searchParams.set(param, String(f.value));
      else remaining.push(f);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 20000);
    try {
      const res = await fetch(url, { method: 'GET', headers: this.headers(ctx), signal: controller.signal });
      if (!res.ok) throw new Error(`REST data source ${this.name} returned HTTP ${res.status} for ${entity}`);
      const json = await res.json();
      const data = getPath(json, mapping.mapping.dataPath);
      if (!Array.isArray(data)) throw new Error(`REST data source ${this.name}: expected an array for ${entity}`);
      return { rows: (data as Row[]).slice(0, MAX_QUERY_LIMIT * 4).map((r) => mapping.toCanonicalRow(r)), remaining };
    } finally {
      clearTimeout(timer);
    }
  }

  async query(ctx: RequestContext, entity: EntityName, options: QueryOptions): Promise<Row[]> {
    const { rows, remaining } = await this.fetchRows(ctx, entity, options.filters ?? []);
    return applyQuery(rows, { ...options, filters: remaining });
  }

  async aggregate(ctx: RequestContext, entity: EntityName, options: AggregateOptions): Promise<Row[]> {
    const { rows, remaining } = await this.fetchRows(ctx, entity, options.filters ?? []);
    return applyAggregate(rows, { ...options, filters: remaining });
  }

  async ping(): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(this.config.baseUrl, { method: 'GET', headers: this.headers({} as RequestContext) });
      return { ok: res.status < 500 };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
}
