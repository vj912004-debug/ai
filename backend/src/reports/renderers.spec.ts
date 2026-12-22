import * as XLSX from 'xlsx';
import { renderExcel } from './excel-renderer';
import { renderPdf } from './pdf-renderer';
import { ReportSpec } from './report-spec';
import { signDownload, verifyDownload } from './download-token';

const spec: ReportSpec = {
  title: 'Daily Production Report',
  company: 'Test Co',
  periodLabel: 'Today',
  generatedAt: '2026-03-18 10:00',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  sections: [
    {
      title: 'Engineers',
      summary: '2 engineers',
      tables: [{ title: 'Engineer performance', columns: [{ key: 'name', label: 'Name' }, { key: 'units', label: 'Units', type: 'number' }, { key: 'value', label: 'Value', type: 'currency' }], rows: [{ name: 'Ravi', units: 10, value: 1200 }, { name: 'Anita', units: 7, value: 800 }] }],
      charts: [{ type: 'bar', title: 'Units', xKey: 'name', series: [{ key: 'units', label: 'Units' }], data: [{ name: 'Ravi', units: 10 }, { name: 'Anita', units: 7 }] }],
    },
  ],
  sources: [{ type: 'erp', name: 'Test ERP › production_jobs', asOf: '2026-03-18T04:30:00Z' }],
  warnings: ['sales: not configured'],
};

describe('report renderers', () => {
  it('renders a PDF', async () => {
    const pdf = await renderPdf(spec);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1500);
  });

  it('renders an Excel workbook with numeric cells', () => {
    const wb = XLSX.read(renderExcel(spec), { type: 'buffer' });
    expect(wb.SheetNames).toEqual(['Summary', 'Engineer performance']);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Engineer performance'], { header: 1 });
    expect(rows[1]).toEqual(['Name', 'Units', 'Value']);
    expect(rows[2]).toEqual(['Ravi', 10, 1200]);
  });

  it('signs and verifies download links', () => {
    const token = signDownload('r1', 'c1', 60);
    expect(verifyDownload(token, 'r1')).toEqual({ clientId: 'c1' });
    expect(verifyDownload(token, 'r2')).toBeNull();
    expect(verifyDownload(token.replace(/.$/, 'x'), 'r1')).toBeNull();
    expect(verifyDownload(signDownload('r1', 'c1', -10), 'r1')).toBeNull();
  });
});
