import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RequestContext } from '../common/types';
import { AuditService } from '../audit/audit.service';

export interface PendingAction {
  id: string;
  requested_by: string | null;
  action_type: string;
  description: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected' | 'executed' | 'failed';
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

/**
 * Human-in-the-loop queue for data changes. The engine is read-only: the AI
 * may only PROPOSE a change; a person with ai.actions.approve decides. No
 * write adapter is enabled yet, so approval records the decision for the
 * client's ERP team to apply (or for a future, audited write adapter).
 */
@Injectable()
export class ActionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async propose(ctx: RequestContext, actionType: string, description: string, payload: Record<string, unknown>): Promise<PendingAction> {
    const row = await this.db.withTenant(ctx.clientId, (q) =>
      q.one<PendingAction>(
        `INSERT INTO ai_pending_actions (client_id, requested_by, action_type, description, payload)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [ctx.clientId, ctx.userId, actionType.slice(0, 100), description.slice(0, 2000), JSON.stringify(payload ?? {})],
      ),
    );
    await this.audit.log(ctx, { action: 'action.propose', input: { actionType, description }, status: 'ok' });
    return row!;
  }

  async list(ctx: RequestContext, status?: string): Promise<PendingAction[]> {
    return this.db.withTenant(ctx.clientId, (q) =>
      q.query<PendingAction>(
        `SELECT * FROM ai_pending_actions WHERE client_id = $1 ${status ? 'AND status = $2' : ''} ORDER BY created_at DESC LIMIT 200`,
        status ? [ctx.clientId, status] : [ctx.clientId],
      ),
    );
  }

  async decide(ctx: RequestContext, id: string, decision: 'approved' | 'rejected', note?: string): Promise<PendingAction> {
    const row = await this.db.withTenant(ctx.clientId, async (q) => {
      const current = await q.one<PendingAction>(`SELECT * FROM ai_pending_actions WHERE id = $1 AND client_id = $2 FOR UPDATE`, [id, ctx.clientId]);
      if (!current) throw new NotFoundException('Action not found');
      if (current.status !== 'pending') throw new BadRequestException(`Action is already ${current.status}`);
      if (current.requested_by && current.requested_by === ctx.userId && decision === 'approved') {
        throw new BadRequestException('A different person must approve this change (four-eyes principle)');
      }
      return q.one<PendingAction>(
        `UPDATE ai_pending_actions SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1 RETURNING *`,
        [id, decision, ctx.userId, note ?? null],
      );
    });
    await this.audit.log(ctx, { action: `action.${decision}`, input: { id, note }, status: 'ok' });
    return row!;
  }
}
