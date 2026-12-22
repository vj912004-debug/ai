import { AdapterResult, DateRange, ListQuery, RequestContext, Row } from './common';

export interface ProductionJobQuery extends ListQuery {
  statuses?: string[];
  dateField?: 'start_date' | 'due_date' | 'completed_at';
  engineer?: string;
  machine?: string;
}

export interface ProductionSummary {
  range: DateRange;
  jobsStarted: number;
  jobsCompleted: number;
  unitsCompleted: number;
  openJobs: number;
  inProgressJobs: number;
  delayedJobs: number;
  onTimeCompletionRate: number | null;
  daily: { date: string; jobsCompleted: number; unitsCompleted: number }[];
}

export interface PerformanceRow extends Row {
  name: string;
  jobsAssigned: number;
  jobsCompleted: number;
  unitsCompleted: number;
  onTimeRate: number | null;
  delayedOpenJobs: number;
  sheetsCompleted: number;
  processedQty: number;
}

export interface ProductionAdapter {
  listJobs(ctx: RequestContext, query: ProductionJobQuery): Promise<AdapterResult>;
  getDelayedJobs(ctx: RequestContext, asOf: string, limit?: number): Promise<AdapterResult>;
  getSummary(ctx: RequestContext, range: DateRange, asOf: string): Promise<AdapterResult<ProductionSummary>>;
  getEngineerPerformance(ctx: RequestContext, range: DateRange, asOf: string): Promise<AdapterResult<PerformanceRow>>;
  getMachinePerformance(ctx: RequestContext, range: DateRange, asOf: string): Promise<AdapterResult<PerformanceRow>>;
}
