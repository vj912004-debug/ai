import * as XLSX from 'xlsx';
import { ExtractedDocument, Extractor, ext } from './extractor.types';

const MAX_TEXT_ROWS = 2000;

/** Excel (xlsx/xls/ods) and CSV via SheetJS. Produces text for RAG + structured tables. */
export class SpreadsheetExtractor implements Extractor {
  supports(mimeType: string, filename: string): boolean {
    return (
      ['xlsx', 'xls', 'xlsm', 'ods', 'csv', 'tsv'].includes(ext(filename)) ||
      mimeType.includes('spreadsheet') ||
      mimeType === 'text/csv' ||
      mimeType === 'application/vnd.ms-excel'
    );
  }

  async extract(buffer: Buffer, filename: string): Promise<ExtractedDocument> {
    const isText = ['csv', 'tsv'].includes(ext(filename));
    const wb = isText
      ? XLSX.read(buffer.toString('utf8'), { type: 'string', raw: false, cellDates: true, FS: ext(filename) === 'tsv' ? '\t' : undefined })
      : XLSX.read(buffer, { type: 'buffer', cellDates: true, cellFormula: false, cellHTML: false });
    const tables: ExtractedDocument['tables'] = [];
    const parts: string[] = [];
    const warnings: string[] = [];

    for (const sheetName of wb.SheetNames.slice(0, 20)) {
      const sheet = wb.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null, raw: false, dateNF: 'yyyy-mm-dd' });
      const headers = rows.length ? Object.keys(rows[0]) : [];
      tables.push({ name: sheetName, headers, rows: rows.slice(0, 5000), totalRows: rows.length });
      parts.push(`## Sheet: ${sheetName} (${rows.length} rows)`);
      parts.push(`Columns: ${headers.join(' | ')}`);
      for (const r of rows.slice(0, MAX_TEXT_ROWS)) {
        parts.push(headers.map((h) => `${h}: ${r[h] ?? ''}`).join('; '));
      }
      if (rows.length > MAX_TEXT_ROWS) warnings.push(`Sheet "${sheetName}": only the first ${MAX_TEXT_ROWS} rows were indexed for search.`);
    }
    return { text: parts.join('\n'), tables, metadata: { sheets: wb.SheetNames }, warnings };
  }
}
