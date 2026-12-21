import { LlmProvider } from '../models/llm.types';
import { stripThinking } from '../models/stream-filter';

export interface InvoiceLineItem {
  description: string;
  quantity: number | null;
  unit_price: number | null;
  amount: number | null;
}

export interface InvoiceData {
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  vendor_name: string | null;
  vendor_tax_id: string | null;
  buyer_name: string | null;
  buyer_tax_id: string | null;
  currency: string | null;
  subtotal: number | null;
  tax_amount: number | null;
  total_amount: number | null;
  payment_terms: string | null;
  line_items: InvoiceLineItem[];
}

export interface InvoiceExtraction {
  data: InvoiceData;
  method: 'ai' | 'pattern';
  checks: { name: string; ok: boolean; detail: string }[];
  warnings: string[];
}

export const INVOICE_SCHEMA = {
  type: 'object',
  properties: {
    invoice_number: { type: ['string', 'null'] },
    invoice_date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    due_date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    vendor_name: { type: ['string', 'null'] },
    vendor_tax_id: { type: ['string', 'null'], description: 'GSTIN / VAT / tax registration number of the seller' },
    buyer_name: { type: ['string', 'null'] },
    buyer_tax_id: { type: ['string', 'null'] },
    currency: { type: ['string', 'null'] },
    subtotal: { type: ['number', 'null'] },
    tax_amount: { type: ['number', 'null'] },
    total_amount: { type: ['number', 'null'] },
    payment_terms: { type: ['string', 'null'] },
    line_items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          description: { type: 'string' },
          quantity: { type: ['number', 'null'] },
          unit_price: { type: ['number', 'null'] },
          amount: { type: ['number', 'null'] },
        },
        required: ['description'],
      },
    },
  },
  required: ['invoice_number', 'total_amount', 'line_items'],
};

const EMPTY: InvoiceData = {
  invoice_number: null,
  invoice_date: null,
  due_date: null,
  vendor_name: null,
  vendor_tax_id: null,
  buyer_name: null,
  buyer_tax_id: null,
  currency: null,
  subtotal: null,
  tax_amount: null,
  total_amount: null,
  payment_terms: null,
  line_items: [],
};

function money(s: string | undefined): number | null {
  if (!s) return null;
  const v = Number(s.replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(v) ? v : null;
}

function normDate(s: string | undefined): string | null {
  if (!s) return null;
  const t = s.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(t);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; // day-first (common in India/EU)
  }
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

const AMOUNT = String.raw`(?:[A-Z₹$€£]{0,3}\.?\s*)?([0-9][0-9,]*(?:\.\d{1,2})?)`;

/** Most specific label wins; a bare "Total" (not "Sub Total") is the last resort, taking the last one. */
function findTotal(text: string): string | undefined {
  const specific = ['grand\\s*total', 'total\\s*amount(?:\\s*payable)?', 'amount\\s*(?:due|payable)', 'invoice\\s*(?:total|value)', 'net\\s*payable'];
  for (const label of specific) {
    const m = new RegExp(`${label}\\s*[:\\-]?\\s*${AMOUNT}`, 'i').exec(text);
    if (m) return m[1];
  }
  const generic = [...text.matchAll(new RegExp(`(?<!sub\\s?-?\\s?)\\btotal\\b\\s*[:\\-]?\\s*${AMOUNT}`, 'gi'))];
  return generic.length ? generic[generic.length - 1][1] : undefined;
}

/** Deterministic regex extraction - used as fallback and to cross-check the AI. */
export function extractInvoicePatterns(text: string): InvoiceData {
  const find = (re: RegExp) => re.exec(text)?.[1]?.trim();
  const data: InvoiceData = { ...EMPTY, line_items: [] };
  data.invoice_number = find(/invoice\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{2,30})/i) ?? null;
  data.invoice_date = normDate(find(/(?:invoice\s*date|date\s*of\s*invoice|dated?)\s*[:\-]?\s*([0-9]{1,4}[-/.][0-9]{1,2}[-/.][0-9]{1,4})/i));
  data.due_date = normDate(find(/due\s*date\s*[:\-]?\s*([0-9]{1,4}[-/.][0-9]{1,2}[-/.][0-9]{1,4})/i));
  data.vendor_tax_id = find(/(?:gstin|gst\s*no\.?|vat\s*(?:no|number)|tax\s*id)\s*[:\-]?\s*([0-9A-Z]{10,15})/i) ?? null;
  data.subtotal = money(find(/(?:sub\s*-?\s*total|taxable\s*value)\s*[:\-]?\s*(?:[A-Z₹$€£]{0,3}\s*)?([0-9,]+(?:\.\d{1,2})?)/i));
  data.tax_amount = money(find(/(?:total\s*tax|tax\s*amount|gst\s*amount|igst|vat)\s*(?:@\s*\d+%?)?\s*[:\-]?\s*(?:[A-Z₹$€£]{0,3}\s*)?([0-9,]+(?:\.\d{1,2})?)/i));
  data.total_amount = money(findTotal(text));
  if (/₹|INR|Rs\.?/i.test(text)) data.currency = 'INR';
  else if (/\$|USD/.test(text)) data.currency = 'USD';
  else if (/€|EUR/.test(text)) data.currency = 'EUR';
  return data;
}

export function validateInvoice(d: InvoiceData): InvoiceExtraction['checks'] {
  const checks: InvoiceExtraction['checks'] = [];
  const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.005);
  checks.push({ name: 'invoice_number_present', ok: Boolean(d.invoice_number), detail: d.invoice_number ?? 'missing' });
  checks.push({ name: 'total_present', ok: d.total_amount !== null, detail: String(d.total_amount ?? 'missing') });
  if (d.subtotal !== null && d.tax_amount !== null && d.total_amount !== null) {
    const ok = close(d.subtotal + d.tax_amount, d.total_amount);
    checks.push({ name: 'subtotal_plus_tax_equals_total', ok, detail: `${d.subtotal} + ${d.tax_amount} vs ${d.total_amount}` });
  }
  const itemAmounts = d.line_items.map((l) => l.amount).filter((a): a is number => typeof a === 'number');
  if (itemAmounts.length && (d.subtotal ?? d.total_amount) !== null) {
    const sum = itemAmounts.reduce((a, b) => a + b, 0);
    const target = d.subtotal ?? d.total_amount!;
    checks.push({ name: 'line_items_sum_matches', ok: close(sum, target), detail: `items ${Math.round(sum * 100) / 100} vs ${target}` });
  }
  for (const l of d.line_items) {
    if (l.quantity !== null && l.unit_price !== null && l.amount !== null && !close(l.quantity * l.unit_price, l.amount)) {
      checks.push({ name: 'line_item_math', ok: false, detail: `${l.description}: ${l.quantity} × ${l.unit_price} ≠ ${l.amount}` });
    }
  }
  if (d.invoice_date && d.due_date && d.due_date < d.invoice_date) {
    checks.push({ name: 'due_after_invoice_date', ok: false, detail: `${d.due_date} < ${d.invoice_date}` });
  }
  return checks;
}

/** AI extraction with JSON-schema output, falling back to patterns. Values are never invented: nulls stay null. */
export async function extractInvoice(llm: LlmProvider | null, text: string): Promise<InvoiceExtraction> {
  const patterns = extractInvoicePatterns(text);
  const warnings: string[] = [];
  if (!text.trim()) {
    return { data: patterns, method: 'pattern', checks: validateInvoice(patterns), warnings: ['Document has no extractable text.'] };
  }
  if (llm) {
    try {
      const res = await llm.chat({
        messages: [
          {
            role: 'system',
            content:
              'Extract invoice fields from the document text. Use null for anything not explicitly present - never guess. ' +
              'Dates as YYYY-MM-DD. Numbers without currency symbols or thousands separators. Respond with JSON only.',
          },
          { role: 'user', content: text.slice(0, 12000) },
        ],
        format: INVOICE_SCHEMA,
        temperature: 0,
      });
      const parsed = JSON.parse(stripThinking(res.content)) as Partial<InvoiceData>;
      const data: InvoiceData = { ...EMPTY, ...parsed, line_items: Array.isArray(parsed.line_items) ? parsed.line_items : [] };
      // Fill gaps from deterministic patterns.
      for (const k of Object.keys(patterns) as (keyof InvoiceData)[]) {
        if (k !== 'line_items' && (data[k] === null || data[k] === undefined) && patterns[k] !== null) {
          (data as unknown as Record<string, unknown>)[k] = patterns[k];
        }
      }
      if (patterns.total_amount !== null && data.total_amount !== null && Math.abs(patterns.total_amount - data.total_amount) > 1) {
        warnings.push(`AI total (${data.total_amount}) differs from the pattern match (${patterns.total_amount}); please verify.`);
      }
      return { data, method: 'ai', checks: validateInvoice(data), warnings };
    } catch (err) {
      warnings.push(`AI extraction failed (${(err as Error).message}); used pattern extraction.`);
    }
  }
  return { data: patterns, method: 'pattern', checks: validateInvoice(patterns), warnings };
}
