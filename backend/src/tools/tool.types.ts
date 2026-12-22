import { ChartPayload, DataSourceRef, DownloadPayload, RequestContext, TablePayload } from '../common/types';
import { ClientAdapters, DomainName } from '../adapters/interfaces';
import { ClientConfig } from '../clients/client-config';
import { JsonSchema } from '../models/llm.types';

export interface ToolContext {
  ctx: RequestContext;
  adapters: ClientAdapters;
  clientConfig: ClientConfig;
  timezone: string;
  currency: string;
  /** Today in the client's timezone (YYYY-MM-DD). */
  today: string;
  /** Documents attached to the current chat message. */
  attachmentIds: string[];
}

export interface ToolResult {
  /** One-line human summary (also shown in the UI tool trace). */
  summary: string;
  /** Compact JSON given to the model. Keep it small. */
  data: unknown;
  tables?: TablePayload[];
  charts?: ChartPayload[];
  sources: DataSourceRef[];
  downloads?: DownloadPayload[];
}

export interface ToolDefinition<A = Record<string, unknown>> {
  name: string;
  description: string;
  /** Permission required to run this tool. */
  permission: string;
  /** Adapter domains that must be configured for this tool to be offered. */
  requires?: DomainName[];
  parameters: JsonSchema;
  /** Example user phrasings, used by the keyword router and the docs. */
  examples?: string[];
  execute(args: A, tc: ToolContext): Promise<ToolResult>;
}
