import { PERMISSIONS } from '../auth/permissions';
import { addDays } from '../common/dates';
import { SalesGroupBy } from '../adapters/interfaces';
import { ToolDefinition } from './tool.types';
import { forModel, money, need, periodProps, rangeFromArgs, source, table } from './tool-helpers';

export const getSalesSummary: ToolDefinition = {
  name: 'get_sales_summary',
  description: 'Sales totals (order count and value, excluding cancelled) for a period, grouped by day, month, customer or status.',
  permission: PERMISSIONS.SALES_READ,
  requires: ['sales'],
  examples: ["Show this month's sales", 'sales by customer this quarter', 'sales trend'],
  parameters: {
    type: 'object',
    properties: { ...periodProps, group_by: { type: 'string', enum: ['day', 'month', 'customer', 'status'], default: 'day' } },
  },
  async execute(args, tc) {
    const range = rangeFromArgs(args, tc, 'this_month');
    const groupBy = (args.group_by as SalesGroupBy) ?? 'day';
    const res = await need(tc.adapters.sales, 'sales').getTotals(tc.ctx, range, groupBy);
    const total = res.rows.reduce((a, r) => a + r.amount, 0);
    const orders = res.rows.reduce((a, r) => a + r.orders, 0);
    const keyLabel = { day: 'Date', month: 'Month', customer: 'Customer', status: 'Status' }[groupBy];
    return {
      summary: `Sales ${range.label}: ${orders} orders worth ${money(total, tc.currency)}`,
      data: { range, currency: tc.currency, totalAmount: total, totalOrders: orders, groupBy, ...forModel(res.rows) },
      tables: [table(`Sales by ${groupBy} – ${range.label}`, [
        { key: 'key', label: keyLabel },
        { key: 'orders', label: 'Orders', type: 'number' },
        { key: 'amount', label: 'Amount', type: 'currency' },
      ], res.rows)],
      charts: res.rows.length
        ? [{
            type: groupBy === 'day' || groupBy === 'month' ? 'line' : groupBy === 'status' ? 'pie' : 'bar',
            title: `Sales by ${groupBy}`,
            xKey: 'key',
            series: [{ key: 'amount', label: `Amount (${tc.currency})` }],
            data: res.rows.slice(0, 40),
          }]
        : undefined,
      sources: [source(res, range.label, 'crm')],
    };
  },
};

export const getSalesPipeline: ToolDefinition = {
  name: 'get_sales_pipeline',
  description: 'Sales pipeline analysis: opportunities by stage with total and probability-weighted value, plus deals closing soon.',
  permission: PERMISSIONS.SALES_READ,
  requires: ['sales'],
  examples: ['sales pipeline', 'open opportunities', 'deals closing this month'],
  parameters: { type: 'object', properties: { include_closed: { type: 'boolean', default: false } } },
  async execute(args, tc) {
    const res = await need(tc.adapters.sales, 'sales').listOpportunities(tc.ctx, {});
    const rows = args.include_closed ? res.rows : res.rows.filter((r) => !['won', 'lost'].includes(String(r.stage)));
    const stages = new Map<string, { stage: string; count: number; value: number; weighted: number }>();
    for (const r of rows) {
      const st = String(r.stage);
      const e = stages.get(st) ?? { stage: st, count: 0, value: 0, weighted: 0 };
      e.count += 1;
      e.value += Number(r.value ?? 0);
      e.weighted += (Number(r.value ?? 0) * Number(r.probability ?? 0)) / 100;
      stages.set(st, e);
    }
    const byStage = [...stages.values()].map((s) => ({ ...s, weighted: Math.round(s.weighted) }));
    const soon = rows.filter((r) => String(r.expected_close) >= tc.today && String(r.expected_close) <= addDays(tc.today, 30));
    const overdue = rows.filter((r) => String(r.expected_close) < tc.today && !['won', 'lost'].includes(String(r.stage)));
    const total = byStage.reduce((a, s) => a + s.value, 0);
    const weighted = byStage.reduce((a, s) => a + s.weighted, 0);
    return {
      summary: `${rows.length} opportunities worth ${money(total, tc.currency)} (weighted ${money(weighted, tc.currency)}); ${soon.length} closing in 30 days, ${overdue.length} past expected close`,
      data: {
        currency: tc.currency,
        totalValue: total,
        weightedValue: weighted,
        byStage,
        closingIn30Days: forModel(soon, ['title', 'customer_name', 'stage', 'value', 'probability', 'expected_close', 'owner'], 15),
        pastExpectedClose: forModel(overdue, ['title', 'customer_name', 'stage', 'value', 'expected_close', 'owner'], 15),
      },
      tables: [
        table('Pipeline by stage', [
          { key: 'stage', label: 'Stage', type: 'status' },
          { key: 'count', label: 'Deals', type: 'number' },
          { key: 'value', label: 'Value', type: 'currency' },
          { key: 'weighted', label: 'Weighted', type: 'currency' },
        ], byStage),
        table('Opportunities', [
          { key: 'title', label: 'Opportunity' },
          { key: 'customer_name', label: 'Customer' },
          { key: 'stage', label: 'Stage', type: 'status' },
          { key: 'value', label: 'Value', type: 'currency' },
          { key: 'probability', label: 'Prob. %', type: 'number' },
          { key: 'expected_close', label: 'Expected Close', type: 'date' },
          { key: 'owner', label: 'Owner' },
        ], rows),
      ],
      charts: byStage.length
        ? [{ type: 'bar', title: 'Pipeline value by stage', xKey: 'stage', series: [{ key: 'value', label: 'Value' }, { key: 'weighted', label: 'Weighted' }], data: byStage }]
        : undefined,
      sources: [source(res, undefined, 'crm')],
    };
  },
};

export const getLeads: ToolDefinition = {
  name: 'get_leads',
  description: 'Lead summaries: leads by status/source/owner for a period, and leads whose next follow-up is due.',
  permission: PERMISSIONS.SALES_READ,
  requires: ['sales'],
  examples: ['lead summary', 'new leads this month'],
  parameters: {
    type: 'object',
    properties: { ...periodProps, status: { type: 'string', enum: ['new', 'contacted', 'qualified', 'lost', 'converted'] } },
  },
  async execute(args, tc) {
    const hasPeriod = Boolean(args.period || args.from || args.to);
    const range = hasPeriod ? rangeFromArgs(args, tc, 'this_month') : undefined;
    const res = await need(tc.adapters.sales, 'sales').listLeads(tc.ctx, {
      statuses: args.status ? [String(args.status)] : undefined,
      from: range?.from,
      to: range?.to,
      limit: 500,
    });
    const count = (key: string) =>
      Object.entries(res.rows.reduce<Record<string, number>>((acc, r) => ((acc[String(r[key])] = (acc[String(r[key])] ?? 0) + 1), acc), {})).map(([k, v]) => ({ [key]: k, leads: v }));
    const byStatus = count('status');
    return {
      summary: `${res.rows.length} leads${range ? ` – ${range.label}` : ''}`,
      data: { byStatus, bySource: count('source'), byOwner: count('owner'), ...forModel(res.rows) },
      tables: [table(`Leads${range ? ` – ${range.label}` : ''}`, [
        { key: 'name', label: 'Contact' },
        { key: 'company', label: 'Company' },
        { key: 'source', label: 'Source' },
        { key: 'status', label: 'Status', type: 'status' },
        { key: 'owner', label: 'Owner' },
        { key: 'created_at', label: 'Created', type: 'date' },
        { key: 'next_follow_up', label: 'Next Follow-up', type: 'date' },
        { key: 'notes', label: 'Notes' },
      ], res.rows)],
      charts: byStatus.length ? [{ type: 'pie', title: 'Leads by status', xKey: 'status', series: [{ key: 'leads', label: 'Leads' }], data: byStatus }] : undefined,
      sources: [source(res, range?.label, 'crm')],
    };
  },
};

export const getFollowUpRecommendations: ToolDefinition = {
  name: 'get_follow_up_recommendations',
  description:
    'Follow-up recommendations: overdue and upcoming follow-up tasks, leads with due follow-ups, and customers with overdue payments to chase. Use for "who should I follow up with".',
  permission: PERMISSIONS.CUSTOMERS_READ,
  requires: ['customers'],
  examples: ['follow-up recommendations', 'who should I follow up with today?'],
  parameters: { type: 'object', properties: { days_ahead: { type: 'integer', minimum: 0, maximum: 30, default: 3 } } },
  async execute(args, tc) {
    const daysAhead = Number(args.days_ahead ?? 3);
    const dueBy = addDays(tc.today, daysAhead);
    const items: Record<string, unknown>[] = [];
    const sources = [];
    const fu = await need(tc.adapters.customers, 'customer').listFollowUps(tc.ctx, { statuses: ['open'], dueBy, limit: 200 });
    sources.push(source(fu, `open follow-ups due by ${dueBy}`, 'crm'));
    for (const f of fu.rows) {
      items.push({
        priority: String(f.due_date) < tc.today ? 'high' : 'medium',
        type: 'Follow-up task',
        who: f.customer_name,
        reason: `${f.subject} (due ${f.due_date})`,
        owner: f.owner,
        due: f.due_date,
      });
    }
    if (tc.adapters.sales && tc.ctx.permissions.has(PERMISSIONS.SALES_READ)) {
      const leads = await tc.adapters.sales.listLeads(tc.ctx, { statuses: ['new', 'contacted', 'qualified'], followUpDueBy: dueBy, limit: 100 });
      sources.push(source(leads, 'leads with follow-up due', 'crm'));
      for (const l of leads.rows) {
        items.push({
          priority: String(l.next_follow_up) < tc.today ? 'high' : 'medium',
          type: 'Lead',
          who: `${l.name} – ${l.company}`,
          reason: `Lead ${l.status}${l.notes ? `: ${l.notes}` : ''}`,
          owner: l.owner,
          due: l.next_follow_up,
        });
      }
    }
    if (tc.adapters.accounts && tc.ctx.permissions.has(PERMISSIONS.ACCOUNTS_READ)) {
      const out = await tc.adapters.accounts.getOutstanding(tc.ctx, tc.today);
      sources.push(source(out, 'overdue receivables', 'erp'));
      for (const o of out.rows.filter((r) => r.overdue > 0).slice(0, 10)) {
        items.push({
          priority: o.max_days_overdue > 30 ? 'high' : 'medium',
          type: 'Payment',
          who: o.customer_name,
          reason: `${money(o.overdue, tc.currency)} overdue, oldest ${o.max_days_overdue} days`,
          owner: null,
          due: o.oldest_due_date,
        });
      }
    }
    items.sort((a, b) => (a.priority === b.priority ? String(a.due).localeCompare(String(b.due)) : a.priority === 'high' ? -1 : 1));
    return {
      summary: `${items.length} follow-ups recommended (${items.filter((i) => i.priority === 'high').length} high priority)`,
      data: forModel(items),
      tables: [table('Recommended follow-ups', [
        { key: 'priority', label: 'Priority', type: 'status' },
        { key: 'type', label: 'Type' },
        { key: 'who', label: 'Customer / Lead' },
        { key: 'reason', label: 'Reason' },
        { key: 'owner', label: 'Owner' },
        { key: 'due', label: 'Due', type: 'date' },
      ], items)],
      sources,
    };
  },
};

export const searchCustomers: ToolDefinition = {
  name: 'search_customers',
  description: 'Find customers by name or code, returning contact details, segment and account owner.',
  permission: PERMISSIONS.CUSTOMERS_READ,
  requires: ['customers'],
  parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  async execute(args, tc) {
    const res = await need(tc.adapters.customers, 'customer').search(tc.ctx, String(args.query), 50);
    return {
      summary: `${res.rows.length} customers match "${args.query}"`,
      data: forModel(res.rows),
      tables: [table('Customers', [
        { key: 'code', label: 'Code' },
        { key: 'name', label: 'Name' },
        { key: 'city', label: 'City' },
        { key: 'segment', label: 'Segment' },
        { key: 'owner', label: 'Account Owner' },
        { key: 'email', label: 'Email' },
        { key: 'phone', label: 'Phone' },
      ], res.rows)],
      sources: [source(res, `search "${args.query}"`, 'crm')],
    };
  },
};

export const getCustomerPurchaseHistory: ToolDefinition = {
  name: 'get_customer_purchase_history',
  description: 'Customer analysis: purchase (sales order) history for one customer with totals, average order value and last order date.',
  permission: PERMISSIONS.CUSTOMERS_READ,
  requires: ['customers'],
  examples: ['purchase history of Apex Engineering', 'customer analysis for Delta Fabricators'],
  parameters: { type: 'object', properties: { customer: { type: 'string', description: 'Customer name or code' } }, required: ['customer'] },
  async execute(args, tc) {
    const res = await need(tc.adapters.customers, 'customer').getPurchaseHistory(tc.ctx, String(args.customer), 500);
    const valid = res.rows.filter((r) => r.status !== 'cancelled');
    const total = valid.reduce((a, r) => a + Number(r.total_amount ?? 0), 0);
    const byMonth = new Map<string, number>();
    for (const r of valid) byMonth.set(String(r.order_date).slice(0, 7), (byMonth.get(String(r.order_date).slice(0, 7)) ?? 0) + Number(r.total_amount ?? 0));
    const customerName = (res.meta?.customer as { name?: string } | undefined)?.name ?? String(args.customer);
    return {
      summary: res.rows.length
        ? `${customerName}: ${valid.length} orders worth ${money(total, tc.currency)}, last order ${valid[0]?.order_date ?? 'n/a'}`
        : `No orders found for "${args.customer}"`,
      data: {
        customer: customerName,
        currency: tc.currency,
        orders: valid.length,
        totalAmount: total,
        averageOrderValue: valid.length ? Math.round(total / valid.length) : null,
        lastOrderDate: valid[0]?.order_date ?? null,
        firstOrderDate: valid[valid.length - 1]?.order_date ?? null,
        ...forModel(res.rows, ['order_no', 'order_date', 'status', 'total_amount'], 25),
      },
      tables: [table(`Purchase history – ${customerName}`, [
        { key: 'order_no', label: 'Order No' },
        { key: 'order_date', label: 'Date', type: 'date' },
        { key: 'status', label: 'Status', type: 'status' },
        { key: 'total_amount', label: 'Amount', type: 'currency' },
      ], res.rows)],
      charts: byMonth.size > 1
        ? [{ type: 'bar', title: 'Purchases by month', xKey: 'month', series: [{ key: 'amount', label: 'Amount' }], data: [...byMonth.entries()].sort().map(([month, amount]) => ({ month, amount })) }]
        : undefined,
      sources: [source(res, `customer "${customerName}"`, 'crm')],
    };
  },
};

export const getOutstandingPayments: ToolDefinition = {
  name: 'get_outstanding_payments',
  description: 'Outstanding payment (receivables) analysis: unpaid / partially paid invoices by customer with overdue amounts and ageing.',
  permission: PERMISSIONS.ACCOUNTS_READ,
  requires: ['accounts'],
  examples: ['Which customers have outstanding payments?', 'overdue receivables', 'pending payments'],
  parameters: { type: 'object', properties: { customer: { type: 'string' }, overdue_only: { type: 'boolean', default: false } } },
  async execute(args, tc) {
    const res = await need(tc.adapters.accounts, 'accounts').getOutstanding(tc.ctx, tc.today, args.customer as string | undefined);
    const rows = args.overdue_only ? res.rows.filter((r) => r.overdue > 0) : res.rows;
    const total = rows.reduce((a, r) => a + r.outstanding, 0);
    const overdue = rows.reduce((a, r) => a + r.overdue, 0);
    const buckets = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    for (const r of rows) {
      if (r.overdue <= 0) continue;
      const d = r.max_days_overdue;
      buckets[d <= 30 ? '0-30' : d <= 60 ? '31-60' : d <= 90 ? '61-90' : '90+'] += r.overdue;
    }
    return {
      summary: `${rows.length} customers owe ${money(total, tc.currency)} (${money(overdue, tc.currency)} overdue) as of ${tc.today}`,
      data: { asOf: tc.today, currency: tc.currency, totalOutstanding: total, totalOverdue: overdue, overdueAgeingByOldestInvoice: buckets, ...forModel(rows) },
      tables: [table(`Outstanding payments (as of ${tc.today})`, [
        { key: 'customer_name', label: 'Customer' },
        { key: 'invoices', label: 'Invoices', type: 'number' },
        { key: 'outstanding', label: 'Outstanding', type: 'currency' },
        { key: 'overdue', label: 'Overdue', type: 'currency' },
        { key: 'oldest_due_date', label: 'Oldest Due', type: 'date' },
        { key: 'max_days_overdue', label: 'Max Days Overdue', type: 'number' },
      ], rows)],
      charts: rows.length
        ? [{ type: 'bar', title: 'Outstanding by customer', xKey: 'customer_name', series: [{ key: 'outstanding', label: 'Outstanding' }, { key: 'overdue', label: 'Overdue' }], data: rows.slice(0, 15) }]
        : undefined,
      sources: [source(res, 'unpaid and partially paid invoices')],
    };
  },
};

export const CRM_TOOLS: ToolDefinition[] = [
  getSalesSummary,
  getSalesPipeline,
  getLeads,
  getFollowUpRecommendations,
  searchCustomers,
  getCustomerPurchaseHistory,
  getOutstandingPayments,
];
