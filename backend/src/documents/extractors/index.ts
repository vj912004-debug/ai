import { Extractor } from './extractor.types';
import { OcrExtractor } from './ocr.extractor';
import { PdfExtractor } from './pdf.extractor';
import { SpreadsheetExtractor } from './spreadsheet.extractor';
import { TextExtractor } from './text.extractor';
import { XmlExtractor } from './xml.extractor';

export * from './extractor.types';

export function buildExtractors(ocr: { enabled: boolean; languages: string; langPath?: string }): Extractor[] {
  return [
    new PdfExtractor(),
    new SpreadsheetExtractor(),
    new XmlExtractor(),
    new OcrExtractor(ocr.enabled, ocr.languages, ocr.langPath),
    new TextExtractor(),
  ];
}

export const SUPPORTED_EXTENSIONS = [
  'pdf', 'xlsx', 'xls', 'xlsm', 'ods', 'csv', 'tsv', 'xml', 'txt', 'md', 'json',
  'png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp', 'webp',
];
