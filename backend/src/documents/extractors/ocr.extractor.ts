import { Logger } from '@nestjs/common';
import { ExtractedDocument, Extractor, ext } from './extractor.types';

interface TesseractModule {
  createWorker(
    langs: string,
    oem?: number,
    options?: Record<string, unknown>,
  ): Promise<{ recognize(img: Buffer): Promise<{ data: { text: string; confidence: number } }>; terminate(): Promise<unknown> }>;
}

/**
 * Local OCR for images using tesseract.js (optional dependency, runs fully
 * offline when OCR_LANG_PATH points to downloaded *.traineddata files).
 */
export class OcrExtractor implements Extractor {
  private readonly logger = new Logger(OcrExtractor.name);

  constructor(
    private readonly enabled: boolean,
    private readonly languages: string,
    private readonly langPath?: string,
  ) {}

  supports(mimeType: string, filename: string): boolean {
    return mimeType.startsWith('image/') || ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp', 'webp'].includes(ext(filename));
  }

  async extract(buffer: Buffer): Promise<ExtractedDocument> {
    if (!this.enabled) {
      return {
        text: '',
        metadata: {},
        warnings: ['Image uploaded but OCR is disabled. Set OCR_ENABLED=true to extract text from images.'],
      };
    }
    let tesseract: TesseractModule;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      tesseract = require('tesseract.js');
    } catch {
      return { text: '', metadata: {}, warnings: ['OCR requested but tesseract.js is not installed (npm install tesseract.js).'] };
    }
    const worker = await tesseract.createWorker(this.languages, undefined, this.langPath ? { langPath: this.langPath, cacheMethod: 'none' } : {});
    try {
      const { data } = await worker.recognize(buffer);
      this.logger.log(`OCR completed (confidence ${data.confidence})`);
      return {
        text: data.text,
        metadata: { ocr: true, confidence: data.confidence },
        warnings: data.confidence < 60 ? ['OCR confidence is low; verify extracted values.'] : [],
      };
    } finally {
      await worker.terminate();
    }
  }
}
