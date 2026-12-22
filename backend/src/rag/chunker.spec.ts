import { chunkText } from './chunker';

describe('chunkText', () => {
  it('returns no chunks for empty text', () => {
    expect(chunkText('   ')).toEqual([]);
  });

  it('splits long text into overlapping chunks within the size limit', () => {
    const para = 'The operator must check the machine before starting. '.repeat(20);
    const text = Array.from({ length: 6 }, (_, i) => `Section ${i}\n\n${para}`).join('\n\n');
    const chunks = chunkText(text, { chunkSize: 800, overlap: 100 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(900);
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
  });

  it('tracks page numbers from extractor markers', () => {
    const text = `[[page:1]]\n${'alpha '.repeat(150)}\n\n[[page:2]]\n${'beta '.repeat(150)}`;
    const chunks = chunkText(text, { chunkSize: 600, overlap: 0 });
    expect(chunks[0].metadata.page).toBe(1);
    expect(chunks[chunks.length - 1].metadata.page).toBe(2);
    expect(chunks.some((c) => c.content.includes('[[page'))).toBe(false);
  });
});
