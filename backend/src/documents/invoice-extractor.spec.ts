import { extractInvoice, extractInvoicePatterns, validateInvoice } from './invoice-extractor';
import { LlmProvider } from '../models/llm.types';

const TEXT = `TAX INVOICE
Sri Steels Pvt Ltd   GSTIN: 33ABCDE1234F1Z5
Invoice No: INV-2026-0042
Invoice Date: 01/12/2026
Due Date: 31/12/2026
Sub Total: 50,040.00
GST Amount: 9,007.20
Grand Total: ₹ 59,047.20`;

describe('invoice extraction', () => {
  it('extracts fields with patterns (day-first dates, Grand Total over Sub Total)', () => {
    const d = extractInvoicePatterns(TEXT);
    expect(d).toMatchObject({
      invoice_number: 'INV-2026-0042',
      invoice_date: '2026-12-01',
      due_date: '2026-12-31',
      vendor_tax_id: '33ABCDE1234F1Z5',
      subtotal: 50040,
      tax_amount: 9007.2,
      total_amount: 59047.2,
      currency: 'INR',
    });
    expect(validateInvoice(d).every((c) => c.ok)).toBe(true);
  });

  it('flags arithmetic mismatches', () => {
    const checks = validateInvoice({ ...extractInvoicePatterns(TEXT), total_amount: 1000 });
    expect(checks.find((c) => c.name === 'subtotal_plus_tax_equals_total')?.ok).toBe(false);
  });

  it('merges AI output with pattern fallback and never invents values', async () => {
    const llm = {
      chat: jest.fn().mockResolvedValue({ content: JSON.stringify({ invoice_number: 'INV-2026-0042', vendor_name: 'Sri Steels Pvt Ltd', total_amount: null, line_items: [] }), toolCalls: [] }),
    } as unknown as LlmProvider;
    const r = await extractInvoice(llm, TEXT);
    expect(r.method).toBe('ai');
    expect(r.data.vendor_name).toBe('Sri Steels Pvt Ltd');
    expect(r.data.total_amount).toBe(59047.2); // filled from patterns
    expect(r.data.buyer_name).toBeNull();
  });

  it('falls back to patterns when the model fails', async () => {
    const llm = { chat: jest.fn().mockRejectedValue(new Error('offline')) } as unknown as LlmProvider;
    const r = await extractInvoice(llm, TEXT);
    expect(r.method).toBe('pattern');
    expect(r.warnings[0]).toMatch(/offline/);
  });
});
