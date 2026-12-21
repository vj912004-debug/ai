import { RequestContext } from '../../common/types';
import { Filter } from '../datasources/datasource.interface';
import { AdapterResult, ProcessingSheetAdapter, ProcessingSheetQuery } from '../interfaces';
import { MappedAdapterBase, rangeFilters } from './base';

export class MappedProcessingSheetAdapter extends MappedAdapterBase implements ProcessingSheetAdapter {
  async listSheets(ctx: RequestContext, q: ProcessingSheetQuery): Promise<AdapterResult> {
    const filters: Filter[] = [...rangeFilters('sheet_date', q.from, q.to)];
    if (q.statuses?.length) filters.push({ field: 'status', op: 'in', value: q.statuses });
    if (q.engineer) filters.push({ field: 'engineer', op: 'ilike', value: q.engineer });
    if (q.machine) filters.push({ field: 'machine', op: 'ilike', value: q.machine });
    if (q.jobNo) filters.push({ field: 'job_no', op: 'ilike', value: q.jobNo });
    const limit = q.limit ?? 100;
    const rows = await this.ds.query(ctx, 'processing_sheets', {
      filters,
      orderBy: [{ field: 'sheet_date', direction: 'desc' }, { field: 'sheet_no', direction: 'asc' }],
      limit,
    });
    return this.result('processing_sheets', rows, limit);
  }
}
