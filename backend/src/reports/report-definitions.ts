import { Period } from '../common/dates';
import { LlmToolCall } from '../models/llm.types';

export interface ReportParams {
  period?: Period;
  from?: string;
  to?: string;
}

export interface ReportDefinition {
  type: string;
  title: string;
  description: string;
  defaultPeriod?: Period;
  /** Tool calls that produce the report sections (reuses the approved tools). */
  steps(p: ReportParams): LlmToolCall[];
}

const periodArgs = (p: ReportParams, fallback: Period) =>
  p.from || p.to ? { from: p.from, to: p.to } : { period: p.period ?? fallback };

export const REPORT_DEFINITIONS: ReportDefinition[] = [
  {
    type: 'production_daily',
    title: 'Daily Production Report',
    description: 'Production KPIs, pending processing sheets, delayed jobs and engineer output for one day.',
    defaultPeriod: 'today',
    steps: (p) => [
      { name: 'get_production_summary', arguments: periodArgs(p, 'today') },
      { name: 'get_pending_processing_sheets', arguments: periodArgs(p, 'today') },
      { name: 'get_delayed_production_jobs', arguments: {} },
      { name: 'get_engineer_performance', arguments: periodArgs(p, 'today') },
    ],
  },
  {
    type: 'production_weekly',
    title: 'Weekly Production Report',
    description: 'Weekly production KPIs, engineer and machine performance, delayed jobs.',
    defaultPeriod: 'this_week',
    steps: (p) => [
      { name: 'get_production_summary', arguments: periodArgs(p, 'this_week') },
      { name: 'get_engineer_performance', arguments: periodArgs(p, 'this_week') },
      { name: 'get_machine_performance', arguments: periodArgs(p, 'this_week') },
      { name: 'get_delayed_production_jobs', arguments: {} },
    ],
  },
  {
    type: 'production_monthly',
    title: 'Monthly Production Report',
    description: 'Month vs previous month comparison, KPIs, engineer and machine performance.',
    defaultPeriod: 'this_month',
    steps: (p) => [
      { name: 'compare_production_periods', arguments: { current: p.period === 'this_week' ? 'this_week' : 'this_month' } },
      { name: 'get_production_summary', arguments: periodArgs(p, 'this_month') },
      { name: 'get_engineer_performance', arguments: periodArgs(p, 'this_month') },
      { name: 'get_machine_performance', arguments: periodArgs(p, 'this_month') },
    ],
  },
  {
    type: 'sales_summary',
    title: 'Sales Summary Report',
    description: 'Sales trend, sales by customer and pipeline.',
    defaultPeriod: 'this_month',
    steps: (p) => [
      { name: 'get_sales_summary', arguments: { ...periodArgs(p, 'this_month'), group_by: 'day' } },
      { name: 'get_sales_summary', arguments: { ...periodArgs(p, 'this_month'), group_by: 'customer' } },
      { name: 'get_sales_pipeline', arguments: {} },
    ],
  },
  {
    type: 'inventory_status',
    title: 'Inventory & Material Shortage Report',
    description: 'Low stock materials and pending purchase orders.',
    steps: () => [
      { name: 'get_low_stock_materials', arguments: {} },
      { name: 'get_purchase_orders', arguments: { status: 'pending' } },
    ],
  },
  {
    type: 'outstanding_payments',
    title: 'Outstanding Payments Report',
    description: 'Receivables by customer with overdue amounts and ageing.',
    steps: () => [{ name: 'get_outstanding_payments', arguments: {} }],
  },
  {
    type: 'crm_followups',
    title: 'CRM Follow-up Report',
    description: 'Recommended follow-ups and lead summary.',
    steps: (p) => [
      { name: 'get_follow_up_recommendations', arguments: { days_ahead: 7 } },
      { name: 'get_leads', arguments: periodArgs(p, 'this_month') },
    ],
  },
];

export function findReport(type: string): ReportDefinition | undefined {
  return REPORT_DEFINITIONS.find((r) => r.type === type);
}
