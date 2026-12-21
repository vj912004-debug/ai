import { promises as fs } from 'fs';
import * as XLSX from 'xlsx';
import { InventoryAdapter, InventoryQuery } from '../interfaces/inventory.adapter';
import { AdapterResult, RequestContext, Row } from '../interfaces/common';

/**
 * Example custom adapter: inventory from a CSV/Excel snapshot that a legacy ERP
 * exports on a schedule (common when there is no database or API access).
 *
 * Client config:
 *   "domains": { "inventory": { "type": "custom", "adapter": "csv-inventory",
 *     "options": { "fileEnv": "ACME_STOCK_FILE",
 *                  "columns": { "sku": "Item Code", "name": "Item Name", "quantity": "Closing Stock",
 *                               "reorder_level": "Min Level", "unit": "UOM", "category": "Group", "location": "Store" } } } }
 *
 * The "as of" time reported to users is the file's modification time, never "now",
 * so stale exports are visible.
 */
export interface CsvInventoryOptions {
  fileEnv: string;
  columns?: Partial<Record<'sku' | 'name' | 'category' | 'unit' | 'quantity' | 'reorder_level' | 'location' | 'unit_cost', string>>;
}

const NUMERIC = new Set(['quantity', 'reorder_level', 'unit_cost']);

export class CsvInventoryAdapter implements InventoryAdapter {
  private cache?: { mtimeMs: number; rows: Row[] };

  constructor(
    private readonly options: CsvInventoryOptions,
    private readonly env: NodeJS.ProcessEnv,
  ) {
    if (!options?.fileEnv) throw new Error('csv-inventory adapter needs options.fileEnv');
  }

  private async load(): Promise<{ rows: Row[]; asOf: string; source: string }> {
    const file = this.env[this.options.fileEnv];
    if (!file) throw new Error(`Environment variable ${this.options.fileEnv} is not set`);
    const stat = await fs.stat(file);
    if (!this.cache || this.cache.mtimeMs !== stat.mtimeMs) {
      const wb = XLSX.read(await fs.readFile(file), { type: 'buffer', raw: false });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
      const map = { sku: 'sku', name: 'name', category: 'category', unit: 'unit', quantity: 'quantity', reorder_level: 'reorder_level', location: 'location', unit_cost: 'unit_cost', ...this.options.columns };
      const rows = raw.map((r) => {
        const row: Row = {};
        for (const [canonical, physical] of Object.entries(map)) {
          const v = physical ? r[physical] : null;
          row[canonical] = NUMERIC.has(canonical) && v !== null && v !== '' ? Number(String(v).replace(/,/g, '')) : v;
        }
        return row;
      });
      this.cache = { mtimeMs: stat.mtimeMs, rows };
    }
    return { rows: this.cache.rows, asOf: new Date(stat.mtimeMs).toISOString(), source: `Stock export (${file.split(/[\\/]/).pop()})` };
  }

  async searchItems(_ctx: RequestContext, query: InventoryQuery): Promise<AdapterResult> {
    const { rows, asOf, source } = await this.load();
    const q = query.search?.toLowerCase();
    const cat = query.category?.toLowerCase();
    const limit = query.limit ?? 50;
    const matched = rows.filter(
      (r) =>
        (!q || String(r.name ?? '').toLowerCase().includes(q) || String(r.sku ?? '').toLowerCase().includes(q)) &&
        (!cat || String(r.category ?? '').toLowerCase() === cat),
    );
    return { rows: matched.slice(0, limit), source, asOf, truncated: matched.length > limit };
  }

  async getLowStock(_ctx: RequestContext, limit = 50): Promise<AdapterResult> {
    const { rows, asOf, source } = await this.load();
    const low = rows
      .filter((r) => typeof r.quantity === 'number' && typeof r.reorder_level === 'number' && r.quantity <= r.reorder_level)
      .sort((a, b) => (a.quantity as number) - (a.reorder_level as number) - ((b.quantity as number) - (b.reorder_level as number)));
    return { rows: low.slice(0, limit), source, asOf, truncated: low.length > limit };
  }
}
