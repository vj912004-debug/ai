import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CsvInventoryAdapter } from './csv-inventory.adapter';
import { RequestContext } from '../../common/types';

const ctx = { clientId: 'c', permissions: new Set(['*']) } as unknown as RequestContext;

describe('CsvInventoryAdapter (example custom adapter)', () => {
  let file: string;
  beforeAll(async () => {
    file = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'csvinv-')), 'stock.csv');
    await fs.writeFile(
      file,
      ['Item Code,Item Name,Group,Closing Stock,Min Level,UOM', 'A-1,Steel Rod,Raw,"1,200",500,kg', 'A-2,Brass Bush,Raw,40,100,nos', 'C-1,Coolant,Consumable,0,20,ltr'].join('\n'),
    );
  });

  const adapter = () =>
    new CsvInventoryAdapter(
      { fileEnv: 'STOCK_FILE', columns: { sku: 'Item Code', name: 'Item Name', category: 'Group', quantity: 'Closing Stock', reorder_level: 'Min Level', unit: 'UOM' } },
      { STOCK_FILE: file },
    );

  it('maps columns, parses numbers and reports the file time as asOf', async () => {
    const res = await adapter().searchItems(ctx, { search: 'rod' });
    expect(res.rows).toEqual([expect.objectContaining({ sku: 'A-1', name: 'Steel Rod', quantity: 1200, reorder_level: 500, unit: 'kg' })]);
    expect(res.asOf).toBe(new Date((await fs.stat(file)).mtimeMs).toISOString());
    expect(res.source).toContain('stock.csv');
  });

  it('finds low stock, worst first', async () => {
    const res = await adapter().getLowStock(ctx);
    expect(res.rows.map((r) => r.sku)).toEqual(['A-2', 'C-1']);
  });

  it('fails clearly when the file is not configured', async () => {
    await expect(new CsvInventoryAdapter({ fileEnv: 'MISSING' }, {}).getLowStock(ctx)).rejects.toThrow('MISSING is not set');
  });
});
