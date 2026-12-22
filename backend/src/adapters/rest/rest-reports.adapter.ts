import { RequestContext } from '../../common/types';
import { Row } from '../canonical';
import { ClientReportDefinition, ReportsAdapter } from '../interfaces';

export interface RestReportsConfig {
  type: 'rest';
  label?: string;
  baseUrl: string;
  listPath: string; // GET -> [{ id, name, description? }]
  runPath: string; // POST, "{id}" placeholder, JSON params -> { columns: string[], rows: object[] }
  headers?: Record<string, string | { env: string }>;
  forwardUserJwt?: boolean;
}

/** Runs reports that already exist inside the client's ERP. */
export class RestReportsAdapter implements ReportsAdapter {
  constructor(
    private readonly config: RestReportsConfig,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  private headers(ctx: RequestContext): Record<string, string> {
    const h: Record<string, string> = { Accept: 'application/json' };
    for (const [k, v] of Object.entries(this.config.headers ?? {})) {
      const value = typeof v === 'string' ? v : this.env[v.env];
      if (value) h[k] = value;
    }
    if (this.config.forwardUserJwt && ctx.userJwt) h.Authorization = `Bearer ${ctx.userJwt}`;
    return h;
  }

  private url(path: string): string {
    return this.config.baseUrl.replace(/\/$/, '') + '/' + path.replace(/^\//, '');
  }

  async listReports(ctx: RequestContext): Promise<ClientReportDefinition[]> {
    const res = await fetch(this.url(this.config.listPath), { headers: this.headers(ctx) });
    if (!res.ok) throw new Error(`Report list failed: HTTP ${res.status}`);
    return (await res.json()) as ClientReportDefinition[];
  }

  async runReport(ctx: RequestContext, id: string, params: Record<string, unknown>) {
    // Reports are read-only in the client ERP even though POST carries the parameters.
    const res = await fetch(this.url(this.config.runPath.replace('{id}', encodeURIComponent(id))), {
      method: 'POST',
      headers: { ...this.headers(ctx), 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!res.ok) throw new Error(`Report ${id} failed: HTTP ${res.status}`);
    const json = (await res.json()) as { columns: string[]; rows: Row[] };
    return { columns: json.columns ?? [], rows: json.rows ?? [], source: `${this.config.label ?? 'Client ERP'} › report ${id}` };
  }
}
