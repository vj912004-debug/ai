import { EntityName, Row } from '../canonical';
import { RequestContext } from '../../common/types';

/** Filter operators supported by every data source. Values are always bound as parameters. */
export type FilterOp = 'eq' | 'neq' | 'in' | 'nin' | 'lt' | 'lte' | 'gt' | 'gte' | 'ilike' | 'is_null' | 'not_null';

export interface Filter {
  field: string; // canonical field
  op: FilterOp;
  value?: unknown;
}

/** Compare two canonical fields of the same row, e.g. quantity <= reorder_level. */
export interface FieldComparison {
  left: string;
  op: 'lt' | 'lte' | 'gt' | 'gte' | 'eq';
  right: string;
}

export interface QueryOptions {
  filters?: Filter[];
  fieldComparisons?: FieldComparison[];
  orderBy?: { field: string; direction?: 'asc' | 'desc' }[];
  limit?: number;
  fields?: string[];
}

export interface AggregateOptions {
  filters?: Filter[];
  groupBy: string[];
  metrics: { fn: 'count' | 'sum' | 'avg' | 'min' | 'max'; field?: string; as: string }[];
  orderBy?: { field: string; direction?: 'asc' | 'desc' }[];
  limit?: number;
}

/**
 * A generic, read-only data source over canonical entities. Implementations
 * translate canonical names to the client's real schema using its mapping.
 */
export interface DataSource {
  readonly kind: string;
  readonly name: string;
  supports(entity: EntityName): boolean;
  query(ctx: RequestContext, entity: EntityName, options: QueryOptions): Promise<Row[]>;
  aggregate(ctx: RequestContext, entity: EntityName, options: AggregateOptions): Promise<Row[]>;
  /** Human readable source label for citations, e.g. "Demo ERP (PostgreSQL)". */
  describe(entity: EntityName): string;
  ping(): Promise<{ ok: boolean; error?: string }>;
  close?(): Promise<void>;
}

export const MAX_QUERY_LIMIT = 5000;
