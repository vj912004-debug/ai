import { Injectable, Logger } from '@nestjs/common';
import { hasPermission } from '../auth/permissions';
import { ClientAdapters } from '../adapters/interfaces';
import { ClientConfig } from '../clients/client-config';
import { LlmToolDefinition } from '../models/llm.types';
import { ToolDefinition } from './tool.types';
import { CRM_TOOLS } from './crm.tools';
import { ERP_TOOLS } from './erp.tools';

/**
 * The ONLY actions the AI can take are the tools registered here. Each tool
 * is a reviewed, parameterized, read-only backend function. The model never
 * writes SQL and never sees credentials.
 */
@Injectable()
export class ToolRegistryService {
  private readonly logger = new Logger(ToolRegistryService.name);
  private readonly tools = new Map<string, ToolDefinition>();

  constructor() {
    for (const t of [...ERP_TOOLS, ...CRM_TOOLS]) this.register(t);
  }

  register(tool: ToolDefinition): void {
    if (!/^[a-z][a-z0-9_]{2,63}$/.test(tool.name)) throw new Error(`Invalid tool name: ${tool.name}`);
    if (this.tools.has(tool.name)) {
      this.logger.warn(`Tool ${tool.name} re-registered`);
    }
    this.tools.set(tool.name, tool as ToolDefinition);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  all(): ToolDefinition[] {
    return [...this.tools.values()];
  }

  /** Tools this user may use for this client (permission + configured adapters + client allow-list). */
  available(permissions: Set<string>, adapters: ClientAdapters, config: ClientConfig): ToolDefinition[] {
    const disabled = new Set(config.disabledTools ?? []);
    return this.all().filter(
      (t) =>
        !disabled.has(t.name) &&
        hasPermission(permissions, t.permission) &&
        (t.requires ?? []).every((d) => Boolean(adapters[d])),
    );
  }

  toLlmTools(tools: ToolDefinition[]): LlmToolDefinition[] {
    return tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
  }
}
