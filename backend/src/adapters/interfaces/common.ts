import { RequestContext } from '../../common/types';
import { DateRange } from '../../common/dates';
import { Row } from '../canonical';

export type { RequestContext, DateRange, Row };

/** Every adapter call returns rows plus where they came from. */
export interface AdapterResult<T = Row> {
  rows: T[];
  source: string;
  asOf: string;
  truncated?: boolean;
  meta?: Record<string, unknown>;
}

export interface ListQuery {
  from?: string;
  to?: string;
  search?: string;
  limit?: number;
}
