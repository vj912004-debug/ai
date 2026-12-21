import { RequestContext } from '../../common/types';
import { DateRange, addDays, daysBetween } from '../../common/dates';
import { Row } from '../canonical';
import { Filter } from '../datasources/datasource.interface';
import { AdapterResult, PerformanceRow, ProductionAdapter, ProductionJobQuery, ProductionSummary } from '../interfaces';
import { MappedAdapterBase, n, rangeFilters, round, s } from './base';

const OPEN = ['pending', 'in_progress', 'on_hold'];
const MAX_ROWS = 5000;

export class MappedProductionAdapter extends MappedAdapterBase implements ProductionAdapter {
  async listJobs(ctx: RequestContext, q: ProductionJobQuery): Promise<AdapterResult> {
    const filters: Filter[] = [...rangeFilters(q.dateField ?? 'start_date', q.from, q.to)];
    if (q.statuses?.length) filters.push({ field: 'status', op: 'in', value: q.statuses });
    if (q.engineer) filters.push({ field: 'engineer', op: 'ilike', value: q.engineer });
    if (q.machine) filters.push({ field: 'machine', op: 'ilike', value: q.machine });
    if (q.search) filters.push({ field: 'job_no', op: 'ilike', value: q.search });
    const limit = q.limit ?? 100;
    const rows = await this.ds.query(ctx, 'production_jobs', {
      filters,
      orderBy: [{ field: q.dateField ?? 'start_date', direction: 'desc' }],
      limit,
    });
    return this.result('production_jobs', rows, limit);
  }

  async getDelayedJobs(ctx: RequestContext, asOf: string, limit = 100): Promise<AdapterResult> {
    const rows = await this.ds.query(ctx, 'production_jobs', {
      filters: [
        { field: 'status', op: 'in', value: OPEN },
        { field: 'due_date', op: 'lt', value: asOf },
      ],
      orderBy: [{ field: 'due_date', direction: 'asc' }],
      limit,
    });
    const enriched = rows.map((r) => ({
      ...r,
      days_delayed: daysBetween(s(r.due_date).slice(0, 10), asOf),
      pending_quantity: Math.max(0, n(r.quantity) - n(r.completed_quantity)),
    }));
    return this.result('production_jobs', enriched, limit);
  }

  /** Jobs relevant to a range: started in it, completed in it, or still open. */
  private async jobsForRange(ctx: RequestContext, range: DateRange): Promise<Row[]> {
    const [started, completed, open] = await Promise.all([
      this.ds.query(ctx, 'production_jobs', { filters: rangeFilters('start_date', range.from, range.to), limit: MAX_ROWS }),
      this.ds.query(ctx, 'production_jobs', { filters: rangeFilters('completed_at', range.from, range.to), limit: MAX_ROWS }),
      this.ds.query(ctx, 'production_jobs', { filters: [{ field: 'status', op: 'in', value: OPEN }], limit: MAX_ROWS }),
    ]);
    const byKey = new Map<string, Row>();
    for (const r of [...started, ...completed, ...open]) byKey.set(s(r.id ?? r.job_no), r);
    return [...byKey.values()];
  }

  async getSummary(ctx: RequestContext, range: DateRange, asOf: string): Promise<AdapterResult<ProductionSummary>> {
    const jobs = await this.jobsForRange(ctx, range);
    const inRange = (d: unknown) => {
      const v = s(d).slice(0, 10);
      return v !== '' && v >= range.from && v <= range.to;
    };
    const completed = jobs.filter((j) => j.status === 'completed' && inRange(j.completed_at));
    const onTime = completed.filter((j) => s(j.completed_at).slice(0, 10) <= s(j.due_date).slice(0, 10));
    const open = jobs.filter((j) => OPEN.includes(s(j.status)));
    const dailyMap = new Map<string, { jobsCompleted: number; unitsCompleted: number }>();
    const days = Math.min(daysBetween(range.from, range.to), 366);
    for (let i = 0; i <= days; i++) dailyMap.set(addDays(range.from, i), { jobsCompleted: 0, unitsCompleted: 0 });
    for (const j of completed) {
      const d = s(j.completed_at).slice(0, 10);
      const e = dailyMap.get(d);
      if (e) {
        e.jobsCompleted += 1;
        e.unitsCompleted += n(j.completed_quantity) || n(j.quantity);
      }
    }
    const summary: ProductionSummary = {
      range,
      jobsStarted: jobs.filter((j) => inRange(j.start_date)).length,
      jobsCompleted: completed.length,
      unitsCompleted: completed.reduce((a, j) => a + (n(j.completed_quantity) || n(j.quantity)), 0),
      openJobs: open.length,
      inProgressJobs: open.filter((j) => j.status === 'in_progress').length,
      delayedJobs: open.filter((j) => s(j.due_date).slice(0, 10) < asOf).length,
      onTimeCompletionRate: completed.length ? round((onTime.length / completed.length) * 100, 1) : null,
      daily: [...dailyMap.entries()].map(([date, v]) => ({ date, ...v })),
    };
    return this.result('production_jobs', [summary]);
  }

  private async performance(
    ctx: RequestContext,
    range: DateRange,
    asOf: string,
    key: 'engineer' | 'machine',
  ): Promise<AdapterResult<PerformanceRow>> {
    const jobs = await this.jobsForRange(ctx, range);
    let sheets: Row[] = [];
    if (this.ds.supports('processing_sheets')) {
      sheets = await this.ds.query(ctx, 'processing_sheets', {
        filters: rangeFilters('sheet_date', range.from, range.to),
        limit: MAX_ROWS,
      });
    }
    const map = new Map<string, PerformanceRow>();
    const get = (name: string): PerformanceRow => {
      const k = name || 'Unassigned';
      let row = map.get(k);
      if (!row) {
        row = { name: k, jobsAssigned: 0, jobsCompleted: 0, unitsCompleted: 0, onTimeRate: null, delayedOpenJobs: 0, sheetsCompleted: 0, processedQty: 0 };
        map.set(k, row);
      }
      return row;
    };
    const onTimeCount = new Map<string, number>();
    for (const j of jobs) {
      const row = get(s(j[key]));
      row.jobsAssigned += 1;
      const completedAt = s(j.completed_at).slice(0, 10);
      if (j.status === 'completed' && completedAt >= range.from && completedAt <= range.to) {
        row.jobsCompleted += 1;
        row.unitsCompleted += n(j.completed_quantity) || n(j.quantity);
        if (completedAt <= s(j.due_date).slice(0, 10)) onTimeCount.set(row.name, (onTimeCount.get(row.name) ?? 0) + 1);
      }
      if (OPEN.includes(s(j.status)) && s(j.due_date).slice(0, 10) < asOf) row.delayedOpenJobs += 1;
    }
    for (const sh of sheets) {
      const row = get(s(sh[key]));
      if (sh.status === 'completed') row.sheetsCompleted += 1;
      row.processedQty += n(sh.processed_qty);
    }
    for (const row of map.values()) {
      row.onTimeRate = row.jobsCompleted ? round(((onTimeCount.get(row.name) ?? 0) / row.jobsCompleted) * 100, 1) : null;
    }
    const rows = [...map.values()].sort((a, b) => b.unitsCompleted - a.unitsCompleted || b.processedQty - a.processedQty);
    const source = this.ds.supports('processing_sheets')
      ? this.sourceOf('production_jobs', 'processing_sheets')
      : this.sourceOf('production_jobs');
    return { rows, source, asOf: new Date().toISOString() };
  }

  getEngineerPerformance(ctx: RequestContext, range: DateRange, asOf: string) {
    return this.performance(ctx, range, asOf, 'engineer');
  }

  getMachinePerformance(ctx: RequestContext, range: DateRange, asOf: string) {
    return this.performance(ctx, range, asOf, 'machine');
  }
}
