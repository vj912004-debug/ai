/**
 * Canonical data model. The AI engine ONLY knows these entity and field
 * names. Each client's configuration maps them onto its real tables/APIs,
 * so no client-specific table names ever appear in the core engine.
 */
export const CANONICAL_ENTITIES = {
  production_jobs: [
    'id', 'job_no', 'product', 'customer_name', 'machine', 'engineer', 'quantity',
    'completed_quantity', 'status', 'start_date', 'due_date', 'completed_at',
  ],
  processing_sheets: [
    'id', 'sheet_no', 'job_no', 'process', 'machine', 'engineer', 'status', 'sheet_date',
    'planned_qty', 'processed_qty', 'remarks',
  ],
  inventory_items: ['id', 'sku', 'name', 'category', 'unit', 'quantity', 'reorder_level', 'location', 'unit_cost'],
  purchase_orders: ['id', 'po_no', 'supplier', 'order_date', 'expected_date', 'status', 'total_amount'],
  purchase_order_items: ['id', 'po_no', 'sku', 'quantity', 'received_quantity'],
  sales_orders: ['id', 'order_no', 'customer_id', 'customer_name', 'order_date', 'status', 'total_amount'],
  opportunities: ['id', 'title', 'customer_name', 'stage', 'value', 'probability', 'expected_close', 'owner'],
  leads: ['id', 'name', 'company', 'source', 'status', 'owner', 'created_at', 'next_follow_up', 'notes'],
  customers: ['id', 'code', 'name', 'email', 'phone', 'city', 'segment', 'owner', 'created_at'],
  invoices: [
    'id', 'invoice_no', 'customer_id', 'customer_name', 'invoice_date', 'due_date', 'amount', 'paid_amount', 'status',
  ],
  follow_ups: ['id', 'customer_name', 'subject', 'due_date', 'status', 'owner'],
} as const;

export type EntityName = keyof typeof CANONICAL_ENTITIES;
export type Row = Record<string, unknown>;

/** Canonical status vocabularies used by the domain logic. */
export const CANONICAL_STATUS = {
  production_jobs: ['pending', 'in_progress', 'completed', 'on_hold', 'cancelled'],
  processing_sheets: ['pending', 'in_progress', 'completed', 'cancelled'],
  purchase_orders: ['draft', 'open', 'partially_received', 'received', 'cancelled'],
  sales_orders: ['open', 'confirmed', 'dispatched', 'delivered', 'cancelled'],
  invoices: ['unpaid', 'partially_paid', 'paid', 'cancelled'],
  leads: ['new', 'contacted', 'qualified', 'lost', 'converted'],
  follow_ups: ['open', 'done'],
} as const;

export function isEntityName(name: string): name is EntityName {
  return Object.prototype.hasOwnProperty.call(CANONICAL_ENTITIES, name);
}

export function isCanonicalField(entity: EntityName, field: string): boolean {
  return (CANONICAL_ENTITIES[entity] as readonly string[]).includes(field);
}
