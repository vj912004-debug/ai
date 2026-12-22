import { EntityName, Row } from '../canonical';
import { RequestContext } from '../../common/types';
import { AggregateOptions, DataSource, QueryOptions } from './datasource.interface';
import { applyAggregate, applyQuery } from './in-memory';

/**
 * Data source over canonical rows held in memory. Intended for automated
 * tests and demos without a database - not for production data.
 */
export class MemoryDataSource implements DataSource {
  readonly kind = 'memory';

  constructor(
    readonly name: string,
    private readonly data: Partial<Record<EntityName, Row[]>>,
  ) {}

  supports(entity: EntityName): boolean {
    return Array.isArray(this.data[entity]);
  }

  describe(entity: EntityName): string {
    return `${this.name} › ${entity}`;
  }

  async query(_ctx: RequestContext, entity: EntityName, options: QueryOptions): Promise<Row[]> {
    return applyQuery(this.data[entity] ?? [], options);
  }

  async aggregate(_ctx: RequestContext, entity: EntityName, options: AggregateOptions): Promise<Row[]> {
    return applyAggregate(this.data[entity] ?? [], options);
  }

  async ping(): Promise<{ ok: boolean }> {
    return { ok: true };
  }
}
