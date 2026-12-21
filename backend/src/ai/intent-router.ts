import { Period } from '../common/dates';
import { LlmToolCall } from '../models/llm.types';

/**
 * High-precision keyword router. Small local models sometimes answer ERP
 * questions without calling a tool; when a question clearly matches a known
 * intent we pre-fetch the data so the answer is always grounded in real
 * records. The model can still call more tools afterwards.
 */
export function detectPeriod(text: string): Period | undefined {
  const t = text.toLowerCase();
  if (/\btoday'?s?\b|\bthis day\b/.test(t)) return 'today';
  if (/\byesterday/.test(t)) return 'yesterday';
  if (/\blast week|previous week/.test(t)) return 'last_week';
  if (/\bthis week|weekly|current week/.test(t)) return 'this_week';
  if (/\blast month|previous month/.test(t)) return 'last_month';
  if (/\bthis month|monthly|current month|month to date|mtd\b/.test(t)) return 'this_month';
  if (/\bthis quarter|quarterly/.test(t)) return 'this_quarter';
  if (/\bthis year|ytd\b|year to date|yearly|annual/.test(t)) return 'this_year';
  if (/last 7 days|past week/.test(t)) return 'last_7_days';
  if (/last 30 days|past month/.test(t)) return 'last_30_days';
  return undefined;
}

interface Rule {
  test: (t: string, hasAttachments: boolean) => boolean;
  call: (t: string, original: string) => LlmToolCall;
}

const withPeriod = (name: string, fallback?: Period, extra: Record<string, unknown> = {}) => (t: string): LlmToolCall => {
  const period = detectPeriod(t) ?? fallback;
  return { name, arguments: { ...(period ? { period } : {}), ...extra } };
};

const RULES: Rule[] = [
  {
    test: (t) => /\breport\b/.test(t) && /(generate|create|make|prepare|download|export|give me|send)/.test(t),
    call: (t) => {
      const format = /excel|xlsx|spreadsheet|sheet/.test(t) ? 'xlsx' : 'pdf';
      let type = 'production_daily';
      if (/sales/.test(t)) type = 'sales_summary';
      else if (/inventory|stock|material/.test(t)) type = 'inventory_status';
      else if (/outstanding|receivable|payment/.test(t)) type = 'outstanding_payments';
      else if (/month/.test(t)) type = 'production_monthly';
      else if (/week/.test(t)) type = 'production_weekly';
      return { name: 'generate_report', arguments: { report_type: type, format } };
    },
  },
  {
    test: (t, a) => a && /invoice|bill\b/.test(t),
    call: () => ({ name: 'analyze_invoice', arguments: {} }),
  },
  {
    test: (t) => /processing sheet|process sheet/.test(t) && /pending|open|today|due|remaining|not (yet )?(done|completed)/.test(t),
    call: withPeriod('get_pending_processing_sheets', 'today'),
  },
  {
    test: (t) => /compar|\bvs\.?\b|versus/.test(t) && /production|output/.test(t),
    call: (t) => ({ name: 'compare_production_periods', arguments: { current: /week/.test(t) ? 'this_week' : 'this_month' } }),
  },
  {
    test: (t) => /(delay|overdue|late|behind schedule|past due)/.test(t) && /(job|order|production|work order)/.test(t) && !/payment|invoice/.test(t),
    call: () => ({ name: 'get_delayed_production_jobs', arguments: {} }),
  },
  {
    test: (t) => /(running low|low stock|low on|shortage|short of|reorder|out of stock|below minimum)/.test(t) || (/\blow\b/.test(t) && /(material|stock|inventory)/.test(t)),
    call: () => ({ name: 'get_low_stock_materials', arguments: {} }),
  },
  {
    test: (t) => /engineer.?(wise|performance|productivity)|performance of (each |the )?engineers?|operator.?wise/.test(t),
    call: withPeriod('get_engineer_performance', 'this_month'),
  },
  {
    test: (t) => /machine.?(wise|performance|utili[sz]ation|productivity)/.test(t),
    call: withPeriod('get_machine_performance', 'this_month'),
  },
  {
    test: (t) => /(production (report|summary|status|output)|daily production|today'?s production|production (today|this week|this month))/.test(t),
    call: withPeriod('get_production_summary', 'today'),
  },
  {
    test: (t) => /(outstanding|overdue payment|receivable|unpaid|pending payment|dues\b|owe)/.test(t),
    call: () => ({ name: 'get_outstanding_payments', arguments: {} }),
  },
  {
    test: (t) => /pipeline|opportunit|deals?\b/.test(t),
    call: () => ({ name: 'get_sales_pipeline', arguments: {} }),
  },
  {
    test: (t) => /follow.?up/.test(t),
    call: () => ({ name: 'get_follow_up_recommendations', arguments: {} }),
  },
  {
    test: (t) => /\bsales\b|revenue|turnover/.test(t) && !/pipeline|lead/.test(t),
    call: (t) => withPeriod('get_sales_summary', 'this_month', /customer/.test(t) ? { group_by: 'customer' } : {})(t),
  },
  {
    test: (t) => /\bleads?\b/.test(t),
    call: withPeriod('get_leads'),
  },
  {
    test: (t) => /purchase order|\bpos?\b|procurement/.test(t),
    call: (t) => ({ name: 'get_purchase_orders', arguments: /pending|open|overdue|outstanding/.test(t) ? { status: 'pending' } : {} }),
  },
  {
    test: (t) => /\bsops?\b|procedure|policy|policies|manual|work instruction|guideline/.test(t),
    call: (_t, original) => ({ name: 'search_documents', arguments: { query: original } }),
  },
  {
    test: (_t, a) => a,
    call: () => ({ name: 'analyze_document', arguments: {} }),
  },
];

export function routeIntent(message: string, opts: { hasAttachments: boolean; available: Set<string> }): LlmToolCall[] {
  const t = message.toLowerCase();
  for (const rule of RULES) {
    if (rule.test(t, opts.hasAttachments)) {
      const call = rule.call(t, message);
      return opts.available.has(call.name) ? [call] : [];
    }
  }
  return [];
}
