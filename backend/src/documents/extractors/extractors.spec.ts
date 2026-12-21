import * as XLSX from 'xlsx';
import { SpreadsheetExtractor } from './spreadsheet.extractor';
import { XmlExtractor } from './xml.extractor';
import { TextExtractor } from './text.extractor';
import { profileTable } from '../documents.service';

describe('extractors', () => {
  it('reads CSV into text and tables', async () => {
    const csv = 'Item,Qty,Price\nBolt,10,5.5\nNut,20,1.25\n';
    const r = await new SpreadsheetExtractor().extract(Buffer.from(csv), 'stock.csv');
    expect(r.tables![0]).toMatchObject({ headers: ['Item', 'Qty', 'Price'], totalRows: 2 });
    expect(r.text).toContain('Item: Bolt; Qty: 10; Price: 5.5');
    const profile = profileTable(r.tables![0]);
    expect(profile.columns.find((c) => c.name === 'Qty')).toMatchObject({ type: 'number', sum: 30 });
  });

  it('reads XLSX workbooks with multiple sheets', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ a: 1, b: 'x' }]), 'First');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ c: 2 }]), 'Second');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const r = await new SpreadsheetExtractor().extract(buf, 'book.xlsx');
    expect(r.tables!.map((t) => t.name)).toEqual(['First', 'Second']);
  });

  it('flattens XML and rejects malformed XML', async () => {
    const r = await new XmlExtractor().extract(Buffer.from('<Invoice><No>7</No><Lines><L>a</L><L>b</L></Lines></Invoice>'));
    expect(r.text).toContain('Invoice.No: 7');
    expect(r.text).toContain('Invoice.Lines.L[1]: b');
    await expect(new XmlExtractor().extract(Buffer.from('<a><b></a>'))).rejects.toThrow(/Invalid XML/);
  });

  it('does not expand XML entities', async () => {
    const xml = '<!DOCTYPE x [<!ENTITY e "BOOM">]><x>&e;</x>';
    const r = await new XmlExtractor().extract(Buffer.from(xml));
    expect(r.text).not.toContain('BOOM');
  });

  it('reads text files', async () => {
    const r = await new TextExtractor().extract(Buffer.from('hello'));
    expect(r.text).toBe('hello');
  });
});
