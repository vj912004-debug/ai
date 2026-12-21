import { registerCustomAdapter } from '../custom-adapter.registry';
import { CsvInventoryAdapter, CsvInventoryOptions } from './csv-inventory.adapter';

/**
 * Register client-specific adapters here. Reference them from a client config with
 *   { "type": "custom", "adapter": "<name>", "options": { ... } }
 *
 * Rules for custom adapters:
 *  - read-only: never write to the client's systems;
 *  - parameterized access only (no string-built SQL from user or model input);
 *  - secrets come from environment variables named in `options`, never from the config itself;
 *  - return honest `asOf` timestamps and a human-readable `source`.
 */
let registered = false;
export function registerCustomAdapters(): void {
  if (registered) return;
  registered = true;
  registerCustomAdapter('csv-inventory', (options, env) => new CsvInventoryAdapter(options as unknown as CsvInventoryOptions, env));
}
