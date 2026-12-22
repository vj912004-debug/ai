import { RequestContext } from '../common/types';
import { ClientAdapters, DomainName } from './interfaces';

/**
 * Extension point for clients whose ERP cannot be described by a mapping
 * (e.g. SOAP services, stored procedures, legacy file drops). Register a
 * factory here and reference it from the client config:
 *
 *   "domains": { "production": { "type": "custom", "adapter": "acme-production", "options": {...} } }
 *
 * Custom adapters MUST stay read-only and use parameterized access only.
 */
export type CustomAdapterFactory = (options: Record<string, unknown>, env: NodeJS.ProcessEnv) => NonNullable<ClientAdapters[DomainName]>;

const registry = new Map<string, CustomAdapterFactory>();

export function registerCustomAdapter(name: string, factory: CustomAdapterFactory): void {
  if (registry.has(name)) throw new Error(`Custom adapter "${name}" is already registered`);
  registry.set(name, factory);
}

export function getCustomAdapterFactory(name: string): CustomAdapterFactory | undefined {
  return registry.get(name);
}

export function clearCustomAdapters(): void {
  registry.clear();
}

export type { RequestContext };
