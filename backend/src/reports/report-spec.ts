import { ChartPayload, DataSourceRef, TablePayload } from '../common/types';

export interface ReportSection {
  title: string;
  summary: string;
  tables: TablePayload[];
  charts: ChartPayload[];
}

export interface ReportSpec {
  title: string;
  company: string;
  periodLabel?: string;
  generatedAt: string;
  generatedBy?: string;
  currency: string;
  timezone: string;
  aiSummary?: string;
  sections: ReportSection[];
  sources: DataSourceRef[];
  warnings: string[];
}
