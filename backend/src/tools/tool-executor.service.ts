import { Injectable } from '@nestjs/common';
import { hasPermission } from '../auth/permissions';
import { AuditService } from '../audit/audit.service';
import { ToolContext, ToolResult } from './tool.types';
import { ToolRegistryService } from './tool-registry.service';
import { ToolArgumentError, validateArgs } from './validate';
import { AdapterNotConfiguredError } from './tool-helpers';

export interface ToolExecution {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  result?: ToolResult;
  error?: string;
}

/** Validates, authorises, runs and audits a single tool call. */
@Injectable()
export class ToolExecutorService {
  constructor(
    private readonly registry: ToolRegistryService,
    private readonly audit: AuditService,
  ) {}

  async execute(name: string, rawArgs: unknown, tc: ToolContext, allowed: Set<string>): Promise<ToolExecution> {
    const started = Date.now();
    const tool = this.registry.get(name);
    const fail = async (error: string, status: 'error' | 'denied', args: Record<string, unknown> = {}): Promise<ToolExecution> => {
      const exec = { name, args, ok: false, durationMs: Date.now() - started, error };
      await this.audit.log(tc.ctx, { action: 'tool.call', tool: name, input: args, outputSummary: error, status, durationMs: exec.durationMs });
      return exec;
    };

    if (!tool || !allowed.has(name)) return fail(`Tool "${name}" is not available.`, 'denied');
    if (!hasPermission(tc.ctx.permissions, tool.permission)) {
      return fail(`You do not have permission (${tool.permission}) to access this information.`, 'denied');
    }
    let args: Record<string, unknown>;
    try {
      args = validateArgs(tool.parameters, rawArgs);
    } catch (err) {
      return fail(`Invalid arguments: ${(err as Error).message}`, 'error', (rawArgs as Record<string, unknown>) ?? {});
    }
    try {
      const result = await tool.execute(args, tc);
      const exec: ToolExecution = { name, args, ok: true, durationMs: Date.now() - started, result };
      await this.audit.log(tc.ctx, { action: 'tool.call', tool: name, input: args, outputSummary: result.summary, status: 'ok', durationMs: exec.durationMs });
      return exec;
    } catch (err) {
      const message =
        err instanceof AdapterNotConfiguredError || err instanceof ToolArgumentError
          ? err.message
          : `The data source returned an error: ${(err as Error).message}`;
      return fail(message, 'error', args);
    }
  }
}
