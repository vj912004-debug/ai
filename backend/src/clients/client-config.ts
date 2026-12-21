import { EntityMappings } from '../adapters/mapping';
import { PostgresDataSourceConfig } from '../adapters/datasources/postgres.datasource';
import { SupabaseDataSourceConfig } from '../adapters/datasources/supabase.datasource';
import { RestDataSourceConfig } from '../adapters/datasources/rest.datasource';
import { RestDocumentsConfig } from '../adapters/rest/rest-documents.adapter';
import { RestReportsConfig } from '../adapters/rest/rest-reports.adapter';
import { DomainName } from '../adapters/interfaces';

export type DataSourceConfig = PostgresDataSourceConfig | SupabaseDataSourceConfig | RestDataSourceConfig;

export interface MappedDomainConfig {
  type: 'mapped';
  dataSource: string;
}

/** A custom adapter class registered in code (adapters/custom-adapter.registry.ts). */
export interface CustomDomainConfig {
  type: 'custom';
  adapter: string;
  options?: Record<string, unknown>;
}

export type DomainConfig = MappedDomainConfig | CustomDomainConfig | RestDocumentsConfig | RestReportsConfig;

export interface ClientJwtConfig {
  /** Verify end-user JWTs issued by the client's own auth (e.g. its Supabase project). */
  secretEnv?: string;
  jwksUrl?: string;
  issuer?: string;
  audience?: string;
  /** Dot paths into the JWT claims. */
  permissionsClaim?: string;
  roleClaim?: string;
}

/**
 * Per-client configuration stored in ai_clients.config. Everything
 * client-specific lives here - the core engine never hardcodes it.
 */
export interface ClientConfig {
  timezone?: string;
  currency?: string;
  locale?: string;
  companyName?: string;
  /** Extra domain knowledge for the system prompt (terminology, units, shifts...). */
  promptContext?: string;
  dataSources?: Record<string, DataSourceConfig>;
  entities?: EntityMappings;
  domains?: Partial<Record<DomainName, DomainConfig>>;
  jwt?: ClientJwtConfig;
  rolePermissions?: Record<string, string[]>;
  suggestedQuestions?: string[];
  disabledTools?: string[];
}

export interface ClientRecord {
  id: string;
  slug: string;
  name: string;
  status: 'active' | 'suspended';
  config: ClientConfig;
}
