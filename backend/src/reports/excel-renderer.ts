import * as XLSX from 'xlsx';
import { ReportSpec } from './report-spec';

function sheetName(base: string, used: Set<string>): string {
  const clean = base.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28) || 'Sheet';
  let name = clean;
  let i = 2;
  while (used.has(name.toLowerCase())) name = `${clean.slice(0, 25)} (${i++})`;
  used.add(name.toLowerCase());
  return name;
}

/** Excel report: a Summary sheet plus one sheet per table, with real numeric cells. */
export function renderExcel(spec: ReportSpec): Buffer {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();

  const summary: (string | number | null)[][] = [
    [spec.title],
    [spec.company],
    ['Period', spec.periodLabel ?? '—'],
    ['Generated', `${spec.generatedAt} (${spec.timezone})`],
    ['Currency', spec.currency],
    [],
  ];
  if (spec.aiSummary) summary.push(['AI summary (verify against the data sheets)'], [spec.aiSummary], []);
  summary.push(['Section', 'Summary']);
  for (const s of spec.sections) summary.push([s.title, s.summary]);
  if (spec.warnings.length) {
    summary.push([], ['Warnings']);
    for (const w of spec.warnings) summary.push([w]);
  }
  summary.push([], ['Data sources', 'Detail', 'As of']);
  for (const src of spec.sources) summary.push([src.name, src.detail ?? '', src.asOf]);
  const ws = XLSX.utils.aoa_to_sheet(summary);
  ws['!cols'] = [{ wch: 45 }, { wch: 90 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, ws, sheetName('Summary', used));

  for (const section of spec.sections) {
    for (const table of section.tables) {
      const header = table.columns.map((c) => c.label);
      const rows = table.rows.map((r) =>
        table.columns.map((c) => {
          const v = r[c.key];
          if (v === null || v === undefined) return null;
          if (['number', 'currency', 'percent'].includes(c.type ?? '') && v !== '' && !Number.isNaN(Number(v))) return Number(v);
          return typeof v === 'object' ? JSON.stringify(v) : (v as string | number | boolean);
        }),
      );
      const sheet = XLSX.utils.aoa_to_sheet([[table.title], header, ...rows]);
      sheet['!cols'] = table.columns.map((c) => ({ wch: Math.min(40, Math.max(10, c.label.length + 2)) }));
      sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 1, c: 0 }, e: { r: 1 + rows.length, c: Math.max(0, header.length - 1) } }) };
      XLSX.utils.book_append_sheet(wb, sheet, sheetName(table.title, used));
    }
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer;
}
