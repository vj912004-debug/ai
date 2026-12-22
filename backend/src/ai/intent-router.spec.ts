import { detectPeriod, routeIntent } from './intent-router';

const all = new Set([
  'get_pending_processing_sheets', 'get_delayed_production_jobs', 'get_low_stock_materials', 'get_sales_summary',
  'get_outstanding_payments', 'get_engineer_performance', 'generate_report', 'compare_production_periods',
  'search_documents', 'analyze_invoice', 'analyze_document', 'get_follow_up_recommendations', 'get_production_summary',
]);

describe('intent router', () => {
  const cases: [string, string, Record<string, unknown>][] = [
    ["Show today's pending processing sheets", 'get_pending_processing_sheets', { period: 'today' }],
    ['Which production jobs are delayed?', 'get_delayed_production_jobs', {}],
    ['Which materials are running low?', 'get_low_stock_materials', {}],
    ["Show this month's sales", 'get_sales_summary', { period: 'this_month' }],
    ['Which customers have outstanding payments?', 'get_outstanding_payments', {}],
    ['Show engineer-wise performance', 'get_engineer_performance', { period: 'this_month' }],
    ["Generate today's production report", 'generate_report', { report_type: 'production_daily', format: 'pdf' }],
    ["Compare this month's production with last month", 'compare_production_periods', { current: 'this_month' }],
    ['Find the relevant company SOP', 'search_documents', {}],
  ];
  it.each(cases)('%s -> %s', (q, tool, args) => {
    const [call] = routeIntent(q, { hasAttachments: false, available: all });
    expect(call.name).toBe(tool);
    expect(call.arguments).toMatchObject(args);
  });

  it('uses attachments for invoices and documents', () => {
    expect(routeIntent('Analyse this invoice', { hasAttachments: true, available: all })[0].name).toBe('analyze_invoice');
    expect(routeIntent('What is this about?', { hasAttachments: true, available: all })[0].name).toBe('analyze_document');
  });

  it('does not route general questions or unavailable tools', () => {
    expect(routeIntent('Hello, who are you?', { hasAttachments: false, available: all })).toEqual([]);
    expect(routeIntent('Which materials are running low?', { hasAttachments: false, available: new Set() })).toEqual([]);
  });

  it('detects periods', () => {
    expect(detectPeriod('sales last month')).toBe('last_month');
    expect(detectPeriod('weekly summary')).toBe('this_week');
    expect(detectPeriod('anything')).toBeUndefined();
  });
});
