/**
 * Splits text into overlapping chunks along natural boundaries (headings,
 * paragraphs, sentences) so retrieved passages stay readable and cite-able.
 */
export interface Chunk {
  index: number;
  content: string;
  metadata: { page?: number; heading?: string; charStart: number; charEnd: number };
}

export interface ChunkOptions {
  chunkSize?: number; // target characters per chunk
  overlap?: number; // characters carried over between chunks
}

const PAGE_MARK = /\f|\[\[page:(\d+)\]\]/g;

export function chunkText(text: string, opts: ChunkOptions = {}): Chunk[] {
  const chunkSize = Math.max(200, opts.chunkSize ?? 1200);
  const overlap = Math.min(Math.max(0, opts.overlap ?? 200), Math.floor(chunkSize / 2));
  const clean = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];

  // Track page markers ("[[page:N]]" inserted by the PDF extractor).
  const pageAt: { pos: number; page: number }[] = [];
  let stripped = '';
  let last = 0;
  let pageNo = 1;
  clean.replace(PAGE_MARK, (m, n: string | undefined, offset: number) => {
    stripped += clean.slice(last, offset);
    pageNo = n ? Number(n) : pageNo + 1;
    pageAt.push({ pos: stripped.length, page: pageNo });
    last = offset + m.length;
    return m;
  });
  stripped += clean.slice(last);
  const pageFor = (pos: number) => {
    let p = pageAt.length ? 1 : undefined;
    for (const mark of pageAt) if (mark.pos <= pos) p = mark.page;
    return p;
  };

  const units = splitUnits(stripped, chunkSize);
  const chunks: Chunk[] = [];
  let current = '';
  let start = 0;
  let cursor = 0;
  let heading: string | undefined;

  const push = () => {
    const content = current.trim();
    if (content) {
      chunks.push({
        index: chunks.length,
        content,
        metadata: { page: pageFor(start), heading, charStart: start, charEnd: start + current.length },
      });
    }
  };

  for (const unit of units) {
    const h = /^(#{1,6}\s+.+|[A-Z][A-Z0-9 &/\-]{3,60}:?)$/.exec(unit.trim());
    if (h && unit.trim().length < 80) heading = unit.trim().replace(/^#+\s*/, '');
    if (current.length + unit.length > chunkSize && current.length > 0) {
      push();
      const tail = current.slice(Math.max(0, current.length - overlap));
      const cut = tail.search(/\s/);
      const carried = cut >= 0 ? tail.slice(cut + 1) : tail;
      start = cursor - carried.length;
      current = carried;
    }
    if (!current) start = cursor;
    current += unit;
    cursor += unit.length;
  }
  push();
  return chunks;
}

/** Paragraphs → sentences → hard splits, each no longer than maxLen. */
function splitUnits(text: string, maxLen: number): string[] {
  const paragraphs = text.split(/(\n\n)/);
  const units: string[] = [];
  for (const p of paragraphs) {
    if (p.length <= maxLen) {
      units.push(p);
      continue;
    }
    const sentences = p.split(/(?<=[.!?;])\s+|\n/);
    for (const s of sentences) {
      if (s.length <= maxLen) units.push(s + ' ');
      else for (let i = 0; i < s.length; i += maxLen) units.push(s.slice(i, i + maxLen));
    }
  }
  return units.filter((u) => u.length > 0);
}
