import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createHash } from 'crypto';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { ClientConfig, ClientRecord, DataSourceConfig, DomainConfig } from '../clients/client-config';
import { EntityName } from './canonical';
import { DataSource } from './datasources/datasource.interface';
import { PostgresDataSource } from './datasources/postgres.datasource';
import { RestDataSource } from './datasources/rest.datasource';
import { SupabaseDataSource } from './datasources/supabase.datasource';
import { ResolvedMapping, resolveMappings } from './mapping';
import { ClientAdapters, DOMAIN_NAMES, DomainName } from './interfaces';
import { MappedAccountsAdapter } from './mapped/accounts.mapped';
import { MappedCustomersAdapter } from './mapped/customers.mapped';
import { MappedInventoryAdapter } from './mapped/inventory.mapped';
import { MappedProcessingSheetAdapter } from './mapped/processing.mapped';
import { MappedProductionAdapter } from './mapped/production.mapped';
import { MappedPurchaseAdapter } from './mapped/purchase.mapped';
import { MappedSalesAdapter } from './mapped/sales.mapped';
import { RestDocumentsAdapter } from './rest/rest-documents.adapter';
import { RestReportsAdapter } from './rest/rest-reports.adapter';
import { getCustomAdapterFactory } from './custom-adapter.registry';

/** Entities each mapped domain needs (the first one is required). */
const DOMAIN_ENTITIES: Record<string, EntityName[]> = {
  production: ['production_jobs', 'processing_sheets'],
  processing: ['processing_sheets'],
  inventory: ['inventory_items'],
  purchase: ['purchase_orders', 'purchase_order_items'],
  sales: ['sales_orders', 'opportunities', 'leads'],
  customers: ['customers', 'sales_orders', 'follow_ups'],
  accounts: ['invoices'],
};

interface CacheEntry {
  hash: string;
  adapters: ClientAdapters;
  dataSources: Map<string, DataSource>;
  errors: string[];
}

/**
 * Builds (and caches) the domain adapters for a client from its config.
 * Rebuilt automatically when the config changes.
 */
@Injectable()
export class AdapterFactoryService implements OnModuleDestroy {
  private readonly logger = new Logger(AdapterFactoryService.name);
  private readonly cache = new Map<string, CacheEntry>();
  /** Test hook: pre-built data sources by name (e.g. MemoryDataSource). */
  private readonly injected = new Map<string, DataSource>();

  constructor(@Inject(APP_CONFIG) private readonly appConfig: AppConfig) {}

  registerDataSource(name: string, ds: DataSource): void {
    this.injected.set(name, ds);
    this.cache.clear();
  }

  forClient(client: ClientRecord): CacheEntry {
    const hash = createHash('sha256').update(JSON.stringify(client.config ?? {})).digest('hex');
    const cached = this.cache.get(client.id);
    if (cached && cached.hash === hash) return cached;
    if (cached) void this.closeEntry(cached);
    const entry = this.build(client.config ?? {}, hash);
    for (const e of entry.errors) this.logger.warn(`[client ${client.slug}] ${e}`);
    this.cache.set(client.id, entry);
    return entry;
  }

  adapters(client: ClientRecord): ClientAdapters {
    return this.forClient(client).adapters;
  }

  private build(config: ClientConfig, hash: string): CacheEntry {
    const errors: string[] = [];
    let mappings = new Map<EntityName, ResolvedMapping>();
    try {
      mappings = resolveMappings(config.entities);
    } catch (err) {
      errors.push(`Invalid entity mapping: ${(err as Error).message}`);
    }

    const dataSources = new Map<string, DataSource>();
    for (const [name, dsConfig] of Object.entries(config.dataSources ?? {})) {
      try {
        const injected = this.injected.get(name);
        dataSources.set(name, injected ?? this.createDataSource(name, dsConfig, mappings));
      } catch (err) {
        errors.push(`Data source "${name}" unavailable: ${(err as Error).message}`);
      }
    }

    const adapters: ClientAdapters = {};
    for (const [domain, domainConfig] of Object.entries(config.domains ?? {}) as [DomainName, DomainConfig][]) {
      if (!DOMAIN_NAMES.includes(domain)) {
        errors.push(`Unknown domain "${domain}"`);
        continue;
      }
      try {
        const adapter = this.createDomainAdapter(domain, domainConfig, dataSources);
        if (adapter) (adapters as Record<string, unknown>)[domain] = adapter;
      } catch (err) {
        errors.push(`Domain "${domain}" unavailable: ${(err as Error).message}`);
      }
    }
    return { hash, adapters, dataSources, errors };
  }

  private createDataSource(name: string, cfg: DataSourceConfig, mappings: Map<EntityName, ResolvedMapping>): DataSource {
    switch (cfg.type) {
      case 'postgres': {
        const url = cfg.connectionStringEnv ? process.env[cfg.connectionStringEnv] : undefined;
        if (!url) throw new Error(`env var ${cfg.connectionStringEnv ?? '(connectionStringEnv)'} is not set`);
        return new PostgresDataSource(name, cfg, mappings, url);
      }
      case 'supabase': {
        const url = process.env[cfg.urlEnv];
        const key = process.env[cfg.anonKeyEnv];
        if (!url || !key) throw new Error(`env vars ${cfg.urlEnv} / ${cfg.anonKeyEnv} must be set`);
        return new SupabaseDataSource(name, cfg, mappings, url, key);
      }
      case 'rest':
        return new RestDataSource(name, cfg, mappings);
      default:
        throw new Error(`Unsupported data source type "${(cfg as { type: string }).type}"`);
    }
  }

  private createDomainAdapter(domain: DomainName, cfg: DomainConfig, dataSources: Map<string, DataSource>): unknown {
    if (cfg.type === 'custom') {
      const factory = getCustomAdapterFactory(cfg.adapter);
      if (!factory) throw new Error(`custom adapter "${cfg.adapter}" is not registered`);
      return factory(cfg.options ?? {}, process.env);
    }
    if (cfg.type === 'rest') {
      if (domain === 'documents') return new RestDocumentsAdapter(cfg as never);
      if (domain === 'reports') return new RestReportsAdapter(cfg as never);
      throw new Error(`domain "${domain}" uses a REST data source via type "mapped"; direct "rest" is only for documents/reports`);
    }
    const ds = dataSources.get(cfg.dataSource);
    if (!ds) throw new Error(`data source "${cfg.dataSource}" is not available`);
    const required = DOMAIN_ENTITIES[domain]?.[0];
    if (required && !ds.supports(required)) throw new Error(`entity "${required}" is not mapped`);
    switch (domain) {
      case 'production':
        return new MappedProductionAdapter(ds);
      case 'processing':
        return new MappedProcessingSheetAdapter(ds);
      case 'inventory':
        return new MappedInventoryAdapter(ds);
      case 'purchase':
        return new MappedPurchaseAdapter(ds);
      case 'sales':
        return new MappedSalesAdapter(ds);
      case 'customers':
        return new MappedCustomersAdapter(ds);
      case 'accounts':
        return new MappedAccountsAdapter(ds);
      default:
        throw new Error(`domain "${domain}" does not support the mapped adapter`);
    }
  }

  async health(client: ClientRecord): Promise<{ dataSources: Record<string, { ok: boolean; kind: string; error?: string }>; domains: string[]; errors: string[] }> {
    const entry = this.forClient(client);
    const dataSources: Record<string, { ok: boolean; kind: string; error?: string }> = {};
    for (const [name, ds] of entry.dataSources) dataSources[name] = { kind: ds.kind, ...(await ds.ping()) };
    return { dataSources, domains: Object.keys(entry.adapters), errors: entry.errors };
  }

  private async closeEntry(entry: CacheEntry): Promise<void> {
    for (const [name, ds] of entry.dataSources) {
      if (this.injected.has(name)) continue;
      await ds.close?.().catch(() => undefined);
    }
  }

  async onModuleDestroy(): Promise<void> {
    for (const entry of this.cache.values()) await this.closeEntry(entry);
    this.cache.clear();
  }
}
