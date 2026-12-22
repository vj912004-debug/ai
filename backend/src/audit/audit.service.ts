import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RequestContext } from '../common/types';

export interface AuditEntry {
  action: string;
  tool?: string;
  input?: Record<string, unknown>;
  outputSummary?: string;
  status: 'ok' | 'error' | 'denied';
  durationMs?: number;
}

const SENSITIVE = /(password|secret|token|api[_-]?key|authorization)/i;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[depth]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : redact(v, depth + 1)]),
    );
  }
  if (typeof value === 'string' && value.length > 2000) return value.slice(0, 2000) + '…';
  return value;
}

/** Append-only AI activity log. Failures to log never break the request. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly db: DatabaseService) {}

  async log(ctx: RequestContext, entry: AuditEntry): Promise<void> {
    try {
      await this.db.withTenant(ctx.clientId, (q) =>
        q.query(
          `INSERT INTO ai_activity_logs (client_id, user_id, request_id, action, tool, input, output_summary, status, duration_ms)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            ctx.clientId,
            ctx.userId,
            ctx.requestId,
            entry.action,
            entry.tool ?? null,
            JSON.stringify(redact(entry.input ?? {})),
            entry.outputSummary?.slice(0, 2000) ?? null,
            entry.status,
            entry.durationMs ?? null,
          ],
        ),
      );
    } catch (err) {
      this.logger.warn(`Failed to write activity log: ${(err as Error).message}`);
    }
  }

  async list(ctx: RequestContext, limit = 100, offset = 0) {
    return this.db.withTenant(ctx.clientId, (q) =>
      q.query(
        `SELECT id, user_id, request_id, action, tool, input, output_summary, status, duration_ms, created_at
         FROM ai_activity_logs WHERE client_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
        [ctx.clientId, Math.min(limit, 500), offset],
      ),
    );
  }
}
