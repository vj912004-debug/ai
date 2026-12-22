import { CANONICAL_ENTITIES, EntityName, Row, isCanonicalField, isEntityName } from './canonical';

/**
 * Per-client mapping from a canonical entity to a physical table / resource.
 *
 * {
 *   "table": "production_jobs",              // or "schema.table"
 *   "columns": { "job_no": "JobNumber", "remarks": null }, // canonical -> physical (default: same name; null = unavailable)
 *   "values": { "status": { "completed": ["COMPLETED", "DONE"] } },
 *   "filter": [{ "column": "company_id", "value": 3 }]   // static tenant filter
 * }
 */
export interface EntityMapping {
  /** SQL data sources: table or view (optionally schema-qualified). */
  table?: string;
  /** REST data sources: path relative to baseUrl, and where the row array lives in the JSON. */
  path?: string;
  dataPath?: string;
  /** REST data sources: push filters down as query params, e.g. { "start_date:gte": "from" }. */
  filterParams?: Record<string, string>;
  /** canonical -> physical column; null means "not available in this system". */
  columns?: Record<string, string | null>;
  values?: Record<string, Record<string, (string | number)[]>>;
  filter?: { column: string; value: string | number | boolean }[];
}

export type EntityMappings = Partial<Record<EntityName, EntityMapping>>;

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_$]{0,62}$/;

export function assertIdentifier(name: string, what: string): string {
  if (!IDENTIFIER.test(name)) {
    throw new Error(`Invalid ${what} identifier in client mapping: "${name}"`);
  }
  return name;
}

/** Quote a (possibly schema-qualified) identifier after strict validation. */
export function quoteIdent(name: string, what = 'column'): string {
  const parts = name.split('.');
  if (parts.length > 2) throw new Error(`Invalid ${what} identifier: "${name}"`);
  return parts.map((p) => `"${assertIdentifier(p, what)}"`).join('.');
}

export class ResolvedMapping {
  constructor(
    readonly entity: EntityName,
    readonly mapping: EntityMapping,
  ) {
    if (mapping.table) quoteIdent(mapping.table, 'table');
    for (const [canonical, physical] of Object.entries(mapping.columns ?? {})) {
      if (!isCanonicalField(entity, canonical)) {
        throw new Error(`Mapping for ${entity} references unknown canonical field "${canonical}"`);
      }
      if (physical !== null) assertIdentifier(physical, 'column');
    }
    for (const f of mapping.filter ?? []) assertIdentifier(f.column, 'column');
  }

  get fields(): readonly string[] {
    return CANONICAL_ENTITIES[this.entity];
  }

  isAvailable(field: string): boolean {
    return isCanonicalField(this.entity, field) && this.mapping.columns?.[field] !== null;
  }

  column(field: string): string {
    if (!isCanonicalField(this.entity, field)) {
      throw new Error(`Unknown field "${field}" for entity ${this.entity}`);
    }
    const physical = this.mapping.columns?.[field];
    if (physical === null) throw new Error(`Field "${field}" is not available for ${this.entity} in this system`);
    return physical ?? field;
  }

  /** Canonical filter value(s) -> physical value(s). */
  toPhysicalValues(field: string, value: unknown): unknown[] {
    const map = this.mapping.values?.[field];
    const values = Array.isArray(value) ? value : [value];
    if (!map) return values;
    return values.flatMap((v) => (map[String(v)] ? map[String(v)] : [v]));
  }

  /** Physical row -> canonical row (renames columns, translates value codes). */
  toCanonicalRow(physical: Row): Row {
    const out: Row = {};
    for (const field of this.fields) {
      if (!this.isAvailable(field)) {
        out[field] = null;
        continue;
      }
      const col = this.column(field);
      if (!(col in physical)) continue;
      out[field] = this.toCanonicalValue(field, physical[col]);
    }
    return out;
  }

  toCanonicalValue(field: string, value: unknown): unknown {
    const map = this.mapping.values?.[field];
    if (!map || value === null || value === undefined) return value;
    for (const [canonical, physicals] of Object.entries(map)) {
      if (physicals.some((p) => String(p) === String(value))) return canonical;
    }
    return value;
  }
}

export function resolveMappings(raw: unknown): Map<EntityName, ResolvedMapping> {
  const result = new Map<EntityName, ResolvedMapping>();
  if (!raw || typeof raw !== 'object') return result;
  for (const [entity, mapping] of Object.entries(raw as Record<string, EntityMapping>)) {
    if (!isEntityName(entity)) throw new Error(`Unknown canonical entity "${entity}" in client mapping`);
    if (!mapping || (typeof mapping.table !== 'string' && typeof mapping.path !== 'string')) {
      throw new Error(`Mapping for ${entity} needs a "table" (SQL) or "path" (REST)`);
    }
    result.set(entity, new ResolvedMapping(entity, mapping));
  }
  return result;
}
