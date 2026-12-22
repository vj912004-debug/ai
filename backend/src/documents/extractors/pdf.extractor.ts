import { PDFParse } from 'pdf-parse';
import { ExtractedDocument, Extractor, ext } from './extractor.types';

/** Text-layer PDF extraction (pdf.js via pdf-parse) with page markers for citations. */
export class PdfExtractor implements Extractor {
  supports(mimeType: string, filename: string): boolean {
    return mimeType === 'application/pdf' || ext(filename) === 'pdf';
  }

  async extract(buffer: Buffer): Promise<ExtractedDocument> {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      let info: Record<string, unknown> = {};
      try {
        const meta = await parser.getInfo();
        info = (meta.info ?? {}) as Record<string, unknown>;
      } catch {
        /* metadata is optional */
      }
      const pages = result.pages ?? [];
      const text = pages.length
        ? pages.map((p) => `[[page:${p.num}]]\n${p.text}`).join('\n\n')
        : result.text;
      const warnings: string[] = [];
      const visible = pages.map((p) => p.text).join('').trim();
      if (visible.length < 20 * Math.max(1, result.total)) {
        warnings.push('Very little text found - this PDF may be scanned. Enable OCR (OCR_ENABLED=true) or upload page images.');
      }
      return { text, pageCount: result.total, metadata: { pdfInfo: info }, warnings };
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }
}
