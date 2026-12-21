export interface ExtractedDocument {
  text: string;
  pageCount?: number;
  /** Structured content for spreadsheets / XML, used by analysis tools. */
  tables?: { name: string; headers: string[]; rows: Record<string, unknown>[]; totalRows: number }[];
  metadata: Record<string, unknown>;
  warnings: string[];
}

export interface Extractor {
  supports(mimeType: string, filename: string): boolean;
  extract(buffer: Buffer, filename: string): Promise<ExtractedDocument>;
}

export function ext(filename: string): string {
  const i = filename.lastIndexOf('.');
  return i >= 0 ? filename.slice(i + 1).toLowerCase() : '';
}
