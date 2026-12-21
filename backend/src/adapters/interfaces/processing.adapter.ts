import { AdapterResult, ListQuery, RequestContext } from './common';

export interface ProcessingSheetQuery extends ListQuery {
  statuses?: string[];
  engineer?: string;
  machine?: string;
  jobNo?: string;
}

export interface ProcessingSheetAdapter {
  listSheets(ctx: RequestContext, query: ProcessingSheetQuery): Promise<AdapterResult>;
}
