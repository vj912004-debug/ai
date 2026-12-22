import { PERMISSIONS } from '../auth/permissions';
import { addDays } from '../common/dates';
import { ToolDefinition } from './tool.types';
import { forModel, need, pct, periodProps, rangeFromArgs, source, table } from './tool-helpers';

const JOB_COLUMNS = [
  { key: 'job_no', label: 'Job No' },
  { key: 'product', label: 'Product' },
  { key: 'customer_name', label: 'Customer' },
  { key: 'machine', label: 'Machine' },
  { key: 'engineer', label: 'Engineer' },
  { key: 'quantity', label: 'Qty', type: 'number' as const },
  { key: 'completed_quantity', label: 'Done', type: 'number' as const },
  { key: 'status', label: 'Status', type: 'status' as const },
  { key: 'start_date', label: 'Start', type: 'date' as const },
  { key: 'due_date', label: 'Due', type: 'date' as const },
];

const PERF_COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'jobsAssigned', label: 'Jobs', type: 'number' as const },
  { key: 'jobsCompleted', label: 'Completed', type: 'number' as const },
  { key: 'unitsCompleted', label: 'Units Completed', type: 'number' as const },
  { key: 'onTimeRate', label: 'On-time %', type: 'percent' as const },
  { key: 'delayedOpenJobs', label: 'Delayed Open', type: 'number' as const },
  { key: 'sheetsCompleted', label: 'Sheets Done', type: 'number' as const },
  { key: 'processedQty', label: 'Processed Qty', type: 'number' as const },
];

export const getPendingProcessingSheets: ToolDefinition = {
  name: 'get_pending_processing_sheets',
  description:
    'List processing sheets that are pending or in progress (not completed). Defaults to today. Use for "pending processing sheets", "today\'s processing work".',
  permission: PERMISSIONS.PROCESSING_READ,
  requires: ['processing'],
  examples: ["Show today's pending processing sheets", 'pending processing sheets this week'],
  parameters: {
    type: 'object',
    properties: {
      ...periodProps,
      include_overdue: { type: 'boolean', description: 'Also include pending sheets from earlier dates (default true)', default: true },
      engineer: { type: 'string' },
      machine: { type: 'string' },
    },
  },
  async execute(args, tc) {
    const range = rangeFromArgs(args, tc, 'today');
    const adapter = need(tc.adapters.processing, 'processing sheet');
    const res = await adapter.listSheets(tc.ctx, {
      statuses: ['pending', 'in_progress'],
      from: args.include_overdue === false ? range.from : undefined,
      to: range.to,
      engineer: args.engineer as string | undefined,
      machine: args.machine as string | undefined,
      limit: 500,
    });
    const rows = res.rows.map((r) => ({ ...r, overdue: String(r.sheet_date) < range.from }));
    const overdue = rows.filter((r) => r.overdue).length;
    return {
      summary: `${rows.length} pending processing sheets up to ${range.to}${overdue ? ` (${overdue} carried over from earlier dates)` : ''}`,
      data: { range, pending: rows.length, carriedOver: overdue, ...forModel(rows, ['sheet_no', 'job_no', 'process', 'machine', 'engineer', 'status', 'sheet_date', 'planned_qty', 'remarks']) },
      tables: [
        table(`Pending processing sheets – ${range.label}`, [
          { key: 'sheet_no', label: 'Sheet No' },
          { key: 'job_no', label: 'Job No' },
          { key: 'process', label: 'Process' },
          { key: 'machine', label: 'Machine' },
          { key: 'engineer', label: 'Engineer' },
          { key: 'status', label: 'Status', type: 'status' },
          { key: 'sheet_date', label: 'Date', type: 'date' },
          { key: 'planned_qty', label: 'Planned', type: 'number' },
          { key: 'remarks', label: 'Remarks' },
        ], rows),
      ],
      sources: [source(res, range.label)],
    };
  },
};

export const getProductionJobs: ToolDefinition = {
  name: 'get_production_jobs',
  description: 'List production jobs filtered by status and start-date period, engineer or machine.',
  permission: PERMISSIONS.PRODUCTION_READ,
  requires: ['production'],
  parameters: {
    type: 'object',
    properties: {
      ...periodProps,
      status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'on_hold', 'cancelled', 'open'], description: '"open" = pending + in_progress + on_hold' },
      engineer: { type: 'string' },
      machine: { type: 'string' },
      job_no: { type: 'string' },
    },
  },
  async execute(args, tc) {
    const adapter = need(tc.adapters.production, 'production');
    const hasPeriod = Boolean(args.period || args.from || args.to);
    const range = hasPeriod ? rangeFromArgs(args, tc, 'this_month') : undefined;
    const status = args.status as string | undefined;
    const res = await adapter.listJobs(tc.ctx, {
      statuses: status === 'open' ? ['pending', 'in_progress', 'on_hold'] : status ? [status] : undefined,
      from: range?.from,
      to: range?.to,
      engineer: args.engineer as string | undefined,
      machine: args.machine as string | undefined,
      search: args.job_no as string | undefined,
      limit: 500,
    });
    const label = `${status ? `${status} ` : ''}production jobs${range ? ` – ${range.label}` : ''}`;
    return {
      summary: `${res.rows.length} ${label}`,
      data: forModel(res.rows, JOB_COLUMNS.map((c) => c.key)),
      tables: [table(label.charAt(0).toUpperCase() + label.slice(1), JOB_COLUMNS, res.rows)],
      sources: [source(res, range?.label)],
    };
  },
};

export const getDelayedProductionJobs: ToolDefinition = {
  name: 'get_delayed_production_jobs',
  description: 'Find open production jobs whose due date has passed (delayed orders), with days delayed and pending quantity.',
  permission: PERMISSIONS.PRODUCTION_READ,
  requires: ['production'],
  examples: ['Which production jobs are delayed?', 'delayed orders', 'overdue jobs'],
  parameters: { type: 'object', properties: {} },
  async execute(_args, tc) {
    const res = await need(tc.adapters.production, 'production').getDelayedJobs(tc.ctx, tc.today, 500);
    const rows = res.rows.sort((a, b) => Number(b.days_delayed) - Number(a.days_delayed));
    const byEngineer: Record<string, number> = {};
    for (const r of rows) byEngineer[String(r.engineer ?? 'Unassigned')] = (byEngineer[String(r.engineer ?? 'Unassigned')] ?? 0) + 1;
    return {
      summary: `${rows.length} delayed production jobs as of ${tc.today}`,
      data: {
        asOf: tc.today,
        delayedJobs: rows.length,
        byEngineer,
        ...forModel(rows, ['job_no', 'product', 'customer_name', 'engineer', 'machine', 'status', 'due_date', 'days_delayed', 'pending_quantity']),
      },
      tables: [
        table(`Delayed production jobs (as of ${tc.today})`, [
          ...JOB_COLUMNS.filter((c) => !['start_date', 'completed_quantity'].includes(c.key)),
          { key: 'days_delayed', label: 'Days Late', type: 'number' },
          { key: 'pending_quantity', label: 'Pending Qty', type: 'number' },
        ], rows),
      ],
      charts: rows.length
        ? [{
            type: 'bar',
            title: 'Delayed jobs by engineer',
            xKey: 'engineer',
            series: [{ key: 'jobs', label: 'Delayed jobs' }],
            data: Object.entries(byEngineer).map(([engineer, jobs]) => ({ engineer, jobs })),
          }]
        : undefined,
      sources: [source(res, `due date before ${tc.today}, status open`)],
    };
  },
};

export const getProductionSummary: ToolDefinition = {
  name: 'get_production_summary',
  description:
    'Production KPIs for a period: jobs started/completed, units completed, open, in-progress, delayed jobs and on-time completion rate, with a daily trend. Use for daily/weekly/monthly production summaries.',
  permission: PERMISSIONS.PRODUCTION_READ,
  requires: ['production'],
  examples: ['daily production summary', "today's production", 'production this week'],
  parameters: { type: 'object', properties: { ...periodProps } },
  async execute(args, tc) {
    const range = rangeFromArgs(args, tc, 'today');
    const res = await need(tc.adapters.production, 'production').getSummary(tc.ctx, range, tc.today);
    const s = res.rows[0];
    const { daily, ...kpis } = s;
    return {
      summary: `${range.label}: ${s.jobsCompleted} jobs / ${s.unitsCompleted} units completed, ${s.openJobs} open, ${s.delayedJobs} delayed`,
      data: { ...kpis, daily: daily.length > 31 ? undefined : daily },
      tables: [
        table(`Production KPIs – ${range.label}`, [
          { key: 'metric', label: 'Metric' },
          { key: 'value', label: 'Value', type: 'number' },
        ], [
          { metric: 'Jobs started', value: s.jobsStarted },
          { metric: 'Jobs completed', value: s.jobsCompleted },
          { metric: 'Units completed', value: s.unitsCompleted },
          { metric: 'Open jobs (now)', value: s.openJobs },
          { metric: 'In progress (now)', value: s.inProgressJobs },
          { metric: 'Delayed jobs (now)', value: s.delayedJobs },
          { metric: 'On-time completion %', value: s.onTimeCompletionRate },
        ]),
      ],
      charts: daily.length > 1
        ? [{ type: 'bar', title: 'Units completed per day', xKey: 'date', series: [{ key: 'unitsCompleted', label: 'Units' }, { key: 'jobsCompleted', label: 'Jobs' }], data: daily }]
        : undefined,
      sources: [source(res, range.label)],
    };
  },
};

export const compareProductionPeriods: ToolDefinition = {
  name: 'compare_production_periods',
  description:
    'Compare production KPIs between two periods, e.g. this month vs last month, this week vs last week. Returns both values and % change.',
  permission: PERMISSIONS.PRODUCTION_READ,
  requires: ['production'],
  examples: ["Compare this month's production with last month", 'production this week vs last week'],
  parameters: {
    type: 'object',
    properties: {
      current: { type: 'string', enum: ['this_month', 'this_week', 'today', 'this_quarter', 'last_7_days', 'last_30_days'], default: 'this_month' },
      previous: { type: 'string', enum: ['last_month', 'last_week', 'yesterday', 'previous_equal_length'], description: 'Defaults to the matching previous period' },
    },
  },
  async execute(args, tc) {
    const adapter = need(tc.adapters.production, 'production');
    const curKey = (args.current as string) ?? 'this_month';
    const current = rangeFromArgs({ period: curKey }, tc, 'this_month');
    const prevMap: Record<string, string> = { this_month: 'last_month', this_week: 'last_week', today: 'yesterday' };
    const prevKey = (args.previous as string) ?? prevMap[curKey] ?? 'previous_equal_length';
    let previous;
    if (prevKey === 'previous_equal_length') {
      const len = Math.round((Date.parse(current.to) - Date.parse(current.from)) / 86400000);
      const to = addDays(current.from, -1);
      previous = rangeFromArgs({ from: addDays(to, -len), to }, tc, 'last_month');
    } else {
      previous = rangeFromArgs({ period: prevKey }, tc, 'last_month');
    }
    const [a, b] = await Promise.all([adapter.getSummary(tc.ctx, current, tc.today), adapter.getSummary(tc.ctx, previous, tc.today)]);
    const cur = a.rows[0];
    const prev = b.rows[0];
    const metrics = [
      ['Jobs started', cur.jobsStarted, prev.jobsStarted],
      ['Jobs completed', cur.jobsCompleted, prev.jobsCompleted],
      ['Units completed', cur.unitsCompleted, prev.unitsCompleted],
      ['On-time completion %', cur.onTimeCompletionRate ?? 0, prev.onTimeCompletionRate ?? 0],
    ] as const;
    const rows = metrics.map(([metric, c, p]) => ({ metric, current: c, previous: p, change_pct: pct(Number(c), Number(p)) }));
    return {
      summary: `Production ${current.label} vs ${previous.label}: units ${cur.unitsCompleted} vs ${prev.unitsCompleted}`,
      data: {
        current: current,
        previous: previous,
        comparison: rows,
        note: current.to === tc.today && previous.to < current.from ? 'Current period is still in progress (period-to-date).' : undefined,
      },
      tables: [
        table(`Production: ${current.label} vs ${previous.label}`, [
          { key: 'metric', label: 'Metric' },
          { key: 'current', label: 'Current', type: 'number' },
          { key: 'previous', label: 'Previous', type: 'number' },
          { key: 'change_pct', label: 'Change %', type: 'percent' },
        ], rows),
      ],
      charts: [{
        type: 'bar',
        title: 'Current vs previous period',
        xKey: 'metric',
        series: [{ key: 'current', label: 'Current' }, { key: 'previous', label: 'Previous' }],
        data: rows.filter((r) => !r.metric.includes('%')),
      }],
      sources: [source(a, current.label), source(b, previous.label)],
    };
  },
};

function performanceTool(kind: 'engineer' | 'machine'): ToolDefinition {
  return {
    name: `get_${kind}_performance`,
    description: `${kind === 'engineer' ? 'Engineer' : 'Machine'}-wise performance for a period: jobs, completions, units, on-time %, delayed open jobs, processing sheets and processed quantity.`,
    permission: PERMISSIONS.PRODUCTION_READ,
    requires: ['production'],
    examples: kind === 'engineer' ? ['Show engineer-wise performance', 'engineer performance this month'] : ['machine-wise performance', 'machine utilisation'],
    parameters: { type: 'object', properties: { ...periodProps } },
    async execute(args, tc) {
      const range = rangeFromArgs(args, tc, 'this_month');
      const adapter = need(tc.adapters.production, 'production');
      const res = kind === 'engineer'
        ? await adapter.getEngineerPerformance(tc.ctx, range, tc.today)
        : await adapter.getMachinePerformance(tc.ctx, range, tc.today);
      const label = kind === 'engineer' ? 'Engineer' : 'Machine';
      return {
        summary: `${label}-wise performance for ${range.label}: ${res.rows.length} ${kind}s`,
        data: { range, ...forModel(res.rows) },
        tables: [table(`${label}-wise performance – ${range.label}`, PERF_COLUMNS.map((c) => (c.key === 'name' ? { ...c, label } : c)), res.rows)],
        charts: res.rows.length
          ? [{ type: 'bar', title: `Units completed by ${kind}`, xKey: 'name', series: [{ key: 'unitsCompleted', label: 'Units completed' }, { key: 'processedQty', label: 'Processed qty' }], data: res.rows }]
          : undefined,
        sources: [source(res, range.label)],
      };
    },
  };
}

export const getEngineerPerformance = performanceTool('engineer');
export const getMachinePerformance = performanceTool('machine');

export const getLowStockMaterials: ToolDefinition = {
  name: 'get_low_stock_materials',
  description:
    'Materials at or below reorder level (running low / shortage), with shortage quantity, severity and any open purchase orders covering them.',
  permission: PERMISSIONS.INVENTORY_READ,
  requires: ['inventory'],
  examples: ['Which materials are running low?', 'material shortage', 'stock below reorder level'],
  parameters: { type: 'object', properties: { category: { type: 'string' } } },
  async execute(args, tc) {
    const inv = need(tc.adapters.inventory, 'inventory');
    const res = await inv.getLowStock(tc.ctx, 500);
    let rows = res.rows;
    if (args.category) rows = rows.filter((r) => String(r.category ?? '').toLowerCase().includes(String(args.category).toLowerCase()));
    const sources = [source(res, 'quantity ≤ reorder level')];
    if (tc.adapters.purchase && rows.length) {
      try {
        const open = await tc.adapters.purchase.getOpenOrderItems(tc.ctx, rows.map((r) => String(r.sku)));
        const bySku = new Map<string, { qty: number; pos: string[] }>();
        for (const o of open.rows) {
          const e = bySku.get(String(o.sku)) ?? { qty: 0, pos: [] };
          e.qty += Number(o.open_quantity);
          e.pos.push(`${o.po_no}${o.expected_date ? ` (exp. ${o.expected_date})` : ''}`);
          bySku.set(String(o.sku), e);
        }
        rows = rows.map((r) => {
          const e = bySku.get(String(r.sku));
          return { ...r, on_order_qty: e?.qty ?? 0, open_pos: e?.pos.join(', ') ?? '', uncovered_qty: Math.max(0, Number(r.shortage_qty) - (e?.qty ?? 0)) };
        });
        if (open.rows.length) sources.push(source(open, 'open purchase order lines'));
      } catch {
        /* purchase data is optional enrichment */
      }
    }
    const critical = rows.filter((r) => r.severity === 'critical').length;
    return {
      summary: `${rows.length} materials at or below reorder level (${critical} out of stock)`,
      data: forModel(rows, ['sku', 'name', 'category', 'unit', 'quantity', 'reorder_level', 'shortage_qty', 'severity', 'on_order_qty', 'open_pos', 'uncovered_qty']),
      tables: [
        table('Low stock materials', [
          { key: 'sku', label: 'SKU' },
          { key: 'name', label: 'Material' },
          { key: 'category', label: 'Category' },
          { key: 'quantity', label: 'In Stock', type: 'number' },
          { key: 'reorder_level', label: 'Reorder Level', type: 'number' },
          { key: 'shortage_qty', label: 'Shortage', type: 'number' },
          { key: 'unit', label: 'Unit' },
          { key: 'severity', label: 'Severity', type: 'status' },
          { key: 'on_order_qty', label: 'On Order', type: 'number' },
          { key: 'open_pos', label: 'Open POs' },
        ], rows),
      ],
      charts: rows.length
        ? [{ type: 'bar', title: 'Stock vs reorder level', xKey: 'name', series: [{ key: 'quantity', label: 'In stock' }, { key: 'reorder_level', label: 'Reorder level' }], data: rows.slice(0, 15) }]
        : undefined,
      sources,
    };
  },
};

export const searchInventory: ToolDefinition = {
  name: 'search_inventory',
  description: 'Look up stock for a material/item by name or SKU, or list items in a category.',
  permission: PERMISSIONS.INVENTORY_READ,
  requires: ['inventory'],
  parameters: { type: 'object', properties: { query: { type: 'string', description: 'Item name or SKU' }, category: { type: 'string' } } },
  async execute(args, tc) {
    const res = await need(tc.adapters.inventory, 'inventory').searchItems(tc.ctx, {
      search: args.query as string | undefined,
      category: args.category as string | undefined,
      limit: 200,
    });
    return {
      summary: `${res.rows.length} inventory items found`,
      data: forModel(res.rows),
      tables: [table('Inventory', [
        { key: 'sku', label: 'SKU' },
        { key: 'name', label: 'Item' },
        { key: 'category', label: 'Category' },
        { key: 'quantity', label: 'Qty', type: 'number' },
        { key: 'unit', label: 'Unit' },
        { key: 'reorder_level', label: 'Reorder', type: 'number' },
        { key: 'location', label: 'Location' },
      ], res.rows)],
      sources: [source(res, args.query ? `search "${args.query}"` : undefined)],
    };
  },
};

export const getPurchaseOrders: ToolDefinition = {
  name: 'get_purchase_orders',
  description: 'Purchase order analysis: list POs by status/period/supplier, pending (open) POs and overdue deliveries with totals by supplier.',
  permission: PERMISSIONS.PURCHASE_READ,
  requires: ['purchase'],
  examples: ['pending purchase orders', 'overdue purchase orders', 'purchase orders this month'],
  parameters: {
    type: 'object',
    properties: {
      ...periodProps,
      status: { type: 'string', enum: ['pending', 'draft', 'open', 'partially_received', 'received', 'cancelled'], description: '"pending" = open + partially_received' },
      supplier: { type: 'string' },
    },
  },
  async execute(args, tc) {
    const hasPeriod = Boolean(args.period || args.from || args.to);
    const range = hasPeriod ? rangeFromArgs(args, tc, 'this_month') : undefined;
    const status = args.status as string | undefined;
    const res = await need(tc.adapters.purchase, 'purchase').listOrders(tc.ctx, {
      statuses: status === 'pending' ? ['open', 'partially_received'] : status ? [status] : undefined,
      from: range?.from,
      to: range?.to,
      supplier: args.supplier as string | undefined,
      limit: 500,
    });
    const rows: Record<string, unknown>[] = res.rows.map((r) => ({
      ...r,
      overdue: ['open', 'partially_received'].includes(String(r.status)) && String(r.expected_date) < tc.today,
    }));
    const bySupplier: Record<string, number> = {};
    for (const r of rows) bySupplier[String(r.supplier)] = (bySupplier[String(r.supplier)] ?? 0) + Number(r.total_amount ?? 0);
    const total = rows.reduce((a, r) => a + Number(r.total_amount ?? 0), 0);
    return {
      summary: `${rows.length} purchase orders${status ? ` (${status})` : ''}, total ${Math.round(total)} ${tc.currency}; ${rows.filter((r) => r.overdue).length} overdue`,
      data: { currency: tc.currency, total, overdue: rows.filter((r) => r.overdue).length, bySupplier, ...forModel(rows) },
      tables: [table(`Purchase orders${range ? ` – ${range.label}` : ''}`, [
        { key: 'po_no', label: 'PO No' },
        { key: 'supplier', label: 'Supplier' },
        { key: 'order_date', label: 'Order Date', type: 'date' },
        { key: 'expected_date', label: 'Expected', type: 'date' },
        { key: 'status', label: 'Status', type: 'status' },
        { key: 'total_amount', label: 'Amount', type: 'currency' },
        { key: 'overdue', label: 'Overdue' },
      ], rows)],
      charts: Object.keys(bySupplier).length
        ? [{ type: 'pie', title: 'PO value by supplier', xKey: 'supplier', series: [{ key: 'amount', label: 'Amount' }], data: Object.entries(bySupplier).map(([supplier, amount]) => ({ supplier, amount })) }]
        : undefined,
      sources: [source(res, range?.label)],
    };
  },
};

export const ERP_TOOLS: ToolDefinition[] = [
  getPendingProcessingSheets,
  getProductionJobs,
  getDelayedProductionJobs,
  getProductionSummary,
  compareProductionPeriods,
  getEngineerPerformance,
  getMachinePerformance,
  getLowStockMaterials,
  searchInventory,
  getPurchaseOrders,
];
