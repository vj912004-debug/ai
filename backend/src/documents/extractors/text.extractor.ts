import { ExtractedDocument, Extractor, ext } from './extractor.types';

export class TextExtractor implements Extractor {
  supports(mimeType: string, filename: string): boolean {
    return mimeType.startsWith('text/') || ['txt', 'md', 'markdown', 'json', 'log'].includes(ext(filename));
  }

  async extract(buffer: Buffer): Promise<ExtractedDocument> {
    return { text: buffer.toString('utf8'), metadata: {}, warnings: [] };
  }
}
