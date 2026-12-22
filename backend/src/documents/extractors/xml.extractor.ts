import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { ExtractedDocument, Extractor, ext } from './extractor.types';

/** XML (e-invoices, Tally exports, ERP feeds). Flattens to "path: value" lines. */
export class XmlExtractor implements Extractor {
  supports(mimeType: string, filename: string): boolean {
    return ext(filename) === 'xml' || mimeType === 'application/xml' || mimeType === 'text/xml';
  }

  async extract(buffer: Buffer): Promise<ExtractedDocument> {
    const xml = buffer.toString('utf8');
    const valid = XMLValidator.validate(xml);
    if (valid !== true) throw new Error(`Invalid XML: ${valid.err.msg} (line ${valid.err.line})`);
    // processEntities:false avoids entity-expansion attacks.
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', processEntities: false, parseTagValue: true });
    const obj = parser.parse(xml) as Record<string, unknown>;
    const lines: string[] = [];
    const walk = (node: unknown, path: string, depth: number) => {
      if (lines.length > 20000 || depth > 30) return;
      if (node === null || node === undefined) return;
      if (typeof node !== 'object') {
        lines.push(`${path}: ${String(node)}`);
        return;
      }
      if (Array.isArray(node)) {
        node.forEach((n, i) => walk(n, `${path}[${i}]`, depth + 1));
        return;
      }
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) walk(v, path ? `${path}.${k}` : k, depth + 1);
    };
    walk(obj, '', 0);
    return { text: lines.join('\n'), metadata: { rootElements: Object.keys(obj) }, warnings: [] };
  }
}
