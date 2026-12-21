import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { DatabaseService } from '../database/database.service';
import { DataSourceRef, RequestContext } from '../common/types';
import { Period, resolvePeriod, todayInTz } from '../common/dates';
import { ClientsService } from '../clients/clients.service';
import { AdapterFactoryService } from '../adapters/adapter-factory.service';
import { AuditService } from '../audit/audit.service';
import { LLM_PROVIDER, LlmProvider } from '../models/llm.types';
import { stripThinking } from '../models/stream-filter';
import { ToolExecutorService } from '../tools/tool-executor.service';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { ToolContext } from '../tools/tool.types';
import { REPORT_DEFINITIONS, ReportParams, findReport } from './report-definitions';
import { ReportSpec } from './report-spec';
import { renderExcel } from './excel-renderer';
import { renderPdf } from './pdf-renderer';
import { signDownload } from './download-token';

export interface GenerateReportInput extends ReportParams {
  type: string;
  format: 'pdf' | 'xlsx';
  includeAiSummary?: boolean;
}

export interface ReportRecord {
  id: string;
  report_type: string;
  format: 'pdf' | 'xlsx';
  title: string;
  filename: string;
  params: Record<string, unknown>;
  created_at: string;
  downloadUrl?: string;
}

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly adapterFactory: AdapterFactoryService,
    private readonly registry: ToolRegistryService,
    private readonly executor: ToolExecutorService,
    private readonly audit: AuditService,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  definitions() {
    return REPORT_DEFINITIONS.map(({ type, title, description, defaultPeriod }) => ({ type, title, description, defaultPeriod }));
  }

  /** Collect data with the same approved tools the chat uses (same permissions + audit). */
  async buildSpec(ctx: RequestContext, input: GenerateReportInput): Promise<ReportSpec> {
    const def = findReport(input.type);
    if (!def) throw new BadRequestException(`Unknown report type "${input.type}". Available: ${REPORT_DEFINITIONS.map((r) => r.type).join(', ')}`);
    const client = await this.clients.get(ctx.clientId);
    const cfg = client.config ?? {};
    const timezone = cfg.timezone ?? process.env.DEFAULT_TIMEZONE ?? 'UTC';
    const currency = cfg.currency ?? process.env.DEFAULT_CURRENCY ?? 'USD';
    const adapters = this.adapterFactory.adapters(client);
    const tools = this.registry.available(ctx.permissions, adapters, cfg);
    const allowed = new Set(tools.map((t) => t.name));
    const tc: ToolContext = { ctx, adapters, clientConfig: cfg, timezone, currency, today: todayInTz(timezone), attachmentIds: [] };

    let periodLabel: string | undefined;
    try {
      if (input.from || input.to || input.period || def.defaultPeriod) {
        periodLabel = resolvePeriod((input.period ?? def.defaultPeriod) as Period, timezone, input.from, input.to).label;
      }
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }

    const spec: ReportSpec = {
      title: def.title,
      company: cfg.companyName ?? client.name,
      periodLabel,
      generatedAt: new Date().toLocaleString('en-GB', { timeZone: timezone }),
      generatedBy: ctx.userEmail ?? undefined,
      currency,
      timezone,
      sections: [],
      sources: [],
      warnings: [],
    };
    const seen = new Set<string>();
    for (const step of def.steps(input)) {
      const exec = await this.executor.execute(step.name, step.arguments, tc, allowed);
      if (!exec.ok || !exec.result) {
        spec.warnings.push(`${step.name.replace(/_/g, ' ')}: ${exec.error ?? 'no data'}`);
        continue;
      }
      spec.sections.push({
        title: exec.result.tables?.[0]?.title ?? step.name.replace(/_/g, ' '),
        summary: exec.result.summary,
        tables: exec.result.tables ?? [],
        charts: exec.result.charts ?? [],
      });
      for (const s of exec.result.sources) {
        const key = `${s.name}|${s.detail}`;
        if (!seen.has(key)) {
          seen.add(key);
          spec.sources.push(s as DataSourceRef);
        }
      }
    }
    if (!spec.sections.length) {
      throw new BadRequestException(`No data available for this report. ${spec.warnings.join(' ')}`);
    }
    if (input.includeAiSummary) spec.aiSummary = await this.aiSummary(spec);
    return spec;
  }

  private async aiSummary(spec: ReportSpec): Promise<string | undefined> {
    try {
      const facts = spec.sections.map((s) => ({
        section: s.title,
        summary: s.summary,
        rows: s.tables[0]?.rows.slice(0, 15),
      }));
      const res = await this.llm.chat({
        messages: [
          {
            role: 'system',
            content:
              'Write a short executive summary (max 120 words, 3-5 bullet points) for a business report. Use ONLY the facts provided; do not add numbers that are not present. Plain text bullets starting with "- ".',
          },
          { role: 'user', content: `${spec.title} – ${spec.periodLabel ?? ''}\n${JSON.stringify(facts).slice(0, 10000)}` },
        ],
        temperature: 0.2,
      });
      return stripThinking(res.content) || undefined;
    } catch (err) {
      spec.warnings.push(`AI summary skipped: ${(err as Error).message}`);
      return undefined;
    }
  }

  async generate(ctx: RequestContext, input: GenerateReportInput): Promise<ReportRecord> {
    const started = Date.now();
    if (!['pdf', 'xlsx'].includes(input.format)) throw new BadRequestException('format must be pdf or xlsx');
    const spec = await this.buildSpec(ctx, input);
    const buffer = input.format === 'pdf' ? await renderPdf(spec) : renderExcel(spec);
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const filename = `${input.type}_${stamp}.${input.format}`;

    const record = await this.db.withTenant(ctx.clientId, (q) =>
      q.one<ReportRecord & { file_path: string }>(
        `INSERT INTO ai_reports (client_id, user_id, report_type, format, title, filename, file_path, params)
         VALUES ($1, $2, $3, $4, $5, $6, '', $7)
         RETURNING id, report_type, format, title, filename, params, created_at`,
        [ctx.clientId, ctx.userId, input.type, input.format, spec.title, filename, JSON.stringify({ ...input, periodLabel: spec.periodLabel })],
      ),
    );
    const dir = path.resolve(this.config.storage.dir, ctx.clientId, 'reports');
    await fs.mkdir(dir, { recursive: true });
    const filePath = path.join(dir, `${record!.id}.${input.format}`);
    await fs.writeFile(filePath, buffer);
    await this.db.withTenant(ctx.clientId, (q) => q.query(`UPDATE ai_reports SET file_path = $2 WHERE id = $1`, [record!.id, filePath]));
    await this.audit.log(ctx, {
      action: 'report.generate',
      input: { ...input },
      outputSummary: `${filename} (${buffer.length} bytes, ${spec.sections.length} sections${spec.warnings.length ? `, ${spec.warnings.length} warnings` : ''})`,
      status: 'ok',
      durationMs: Date.now() - started,
    });
    return { ...record!, downloadUrl: this.downloadUrl(ctx, record!.id) };
  }

  downloadUrl(ctx: RequestContext, id: string): string {
    return `/api/ai/reports/${id}/download?token=${signDownload(id, ctx.clientId)}`;
  }

  async list(ctx: RequestContext, limit = 50): Promise<ReportRecord[]> {
    const rows = await this.db.withTenant(ctx.clientId, (q) =>
      q.query<ReportRecord>(
        `SELECT id, report_type, format, title, filename, params, created_at FROM ai_reports
         WHERE client_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [ctx.clientId, Math.min(limit, 200)],
      ),
    );
    return rows.map((r) => ({ ...r, downloadUrl: this.downloadUrl(ctx, r.id) }));
  }

  async file(clientId: string, id: string): Promise<{ filePath: string; filename: string; format: string }> {
    const row = await this.db.withTenant(clientId, (q) =>
      q.one<{ file_path: string; filename: string; format: string }>(`SELECT file_path, filename, format FROM ai_reports WHERE id = $1 AND client_id = $2`, [id, clientId]),
    );
    if (!row || !row.file_path) throw new NotFoundException('Report not found');
    return { filePath: row.file_path, filename: row.filename, format: row.format };
  }
}
