import { PERMISSIONS } from '../auth/permissions';
import { PERIODS } from '../common/dates';
import { ToolDefinition } from '../tools/tool.types';
import { REPORT_DEFINITIONS } from './report-definitions';
import { ReportsService } from './reports.service';

/** Chat tool that produces a downloadable PDF/Excel report. */
export function buildReportTool(reports: ReportsService): ToolDefinition {
  return {
    name: 'generate_report',
    description: `Generate a downloadable PDF or Excel report. Types: ${REPORT_DEFINITIONS.map((r) => `${r.type} (${r.title})`).join('; ')}.`,
    permission: PERMISSIONS.REPORTS,
    examples: ["Generate today's production report", 'Download the sales report as Excel'],
    parameters: {
      type: 'object',
      properties: {
        report_type: { type: 'string', enum: REPORT_DEFINITIONS.map((r) => r.type) },
        format: { type: 'string', enum: ['pdf', 'xlsx'], default: 'pdf' },
        period: { type: 'string', enum: PERIODS },
        from: { type: 'string', format: 'date' },
        to: { type: 'string', format: 'date' },
      },
      required: ['report_type'],
    },
    async execute(args, tc) {
      const record = await reports.generate(tc.ctx, {
        type: String(args.report_type),
        format: (args.format as 'pdf' | 'xlsx') ?? 'pdf',
        period: args.period as never,
        from: args.from as string | undefined,
        to: args.to as string | undefined,
        includeAiSummary: false,
      });
      return {
        summary: `Generated ${record.title} (${record.format.toUpperCase()}): ${record.filename}`,
        data: {
          report: record.title,
          format: record.format,
          filename: record.filename,
          period: record.params.periodLabel,
          instruction: 'Tell the user the report is ready; the download button is shown below your answer. Do not invent its contents.',
        },
        downloads: [{ url: record.downloadUrl!, filename: record.filename, format: record.format }],
        sources: [{ type: 'report', name: record.title, detail: record.filename, asOf: record.created_at }],
      };
    },
  };
}
