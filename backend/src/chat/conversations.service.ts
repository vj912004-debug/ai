import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { MessageAttachments, RequestContext } from '../common/types';

export interface ConversationRow {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count?: number;
  last_message?: string | null;
}

export interface MessageRow {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachments: MessageAttachments;
  model: string | null;
  created_at: string;
}

/** Conversations are private to the user who created them, within their client. */
@Injectable()
export class ConversationsService {
  constructor(private readonly db: DatabaseService) {}

  private owner(ctx: RequestContext): string {
    return ctx.userId ?? `api-key:${ctx.apiKeyId ?? 'anonymous'}`;
  }

  async create(ctx: RequestContext, title?: string): Promise<ConversationRow> {
    const row = await this.db.withTenant(ctx.clientId, (q) =>
      q.one<ConversationRow>(
        `INSERT INTO ai_conversations (client_id, user_id, title) VALUES ($1, $2, $3) RETURNING id, title, created_at, updated_at`,
        [ctx.clientId, this.owner(ctx), (title ?? 'New conversation').slice(0, 120)],
      ),
    );
    return row!;
  }

  async assertOwned(ctx: RequestContext, id: string): Promise<ConversationRow> {
    const row = await this.db.withTenant(ctx.clientId, (q) =>
      q.one<ConversationRow & { user_id: string }>(
        `SELECT id, title, created_at, updated_at, user_id FROM ai_conversations WHERE id = $1 AND client_id = $2 AND NOT archived`,
        [id, ctx.clientId],
      ),
    );
    if (!row) throw new NotFoundException('Conversation not found');
    if (row.user_id !== this.owner(ctx)) throw new ForbiddenException('This conversation belongs to another user');
    return row;
  }

  async list(ctx: RequestContext, opts: { limit?: number; offset?: number; search?: string } = {}): Promise<ConversationRow[]> {
    const params: unknown[] = [ctx.clientId, this.owner(ctx), Math.min(opts.limit ?? 50, 200), opts.offset ?? 0];
    let search = '';
    if (opts.search) {
      params.push(`%${opts.search}%`);
      search = `AND c.title ILIKE $5`;
    }
    return this.db.withTenant(ctx.clientId, (q) =>
      q.query<ConversationRow>(
        `SELECT c.id, c.title, c.created_at, c.updated_at,
                (SELECT count(*) FROM ai_messages m WHERE m.conversation_id = c.id)::int AS message_count,
                (SELECT left(m.content, 160) FROM ai_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
         FROM ai_conversations c
         WHERE c.client_id = $1 AND c.user_id = $2 AND NOT c.archived ${search}
         ORDER BY c.updated_at DESC LIMIT $3 OFFSET $4`,
        params,
      ),
    );
  }

  async messages(ctx: RequestContext, conversationId: string, limit = 200): Promise<MessageRow[]> {
    await this.assertOwned(ctx, conversationId);
    return this.db.withTenant(ctx.clientId, (q) =>
      q.query<MessageRow>(
        `SELECT id, role, content, attachments, model, created_at FROM (
           SELECT * FROM ai_messages WHERE conversation_id = $1 AND client_id = $2 ORDER BY created_at DESC LIMIT $3
         ) m ORDER BY created_at ASC`,
        [conversationId, ctx.clientId, limit],
      ),
    );
  }

  async addMessage(
    ctx: RequestContext,
    conversationId: string,
    role: MessageRow['role'],
    content: string,
    attachments: MessageAttachments = {},
    model?: string,
  ): Promise<MessageRow> {
    return this.db.withTenant(ctx.clientId, async (q) => {
      const row = await q.one<MessageRow>(
        `INSERT INTO ai_messages (conversation_id, client_id, role, content, attachments, model)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, role, content, attachments, model, created_at`,
        [conversationId, ctx.clientId, role, content, JSON.stringify(attachments), model ?? null],
      );
      await q.query(`UPDATE ai_conversations SET updated_at = now() WHERE id = $1`, [conversationId]);
      return row!;
    });
  }

  async rename(ctx: RequestContext, id: string, title: string): Promise<ConversationRow> {
    await this.assertOwned(ctx, id);
    const row = await this.db.withTenant(ctx.clientId, (q) =>
      q.one<ConversationRow>(`UPDATE ai_conversations SET title = $2, updated_at = now() WHERE id = $1 RETURNING id, title, created_at, updated_at`, [
        id,
        title.slice(0, 120),
      ]),
    );
    return row!;
  }

  async remove(ctx: RequestContext, id: string): Promise<void> {
    await this.assertOwned(ctx, id);
    await this.db.withTenant(ctx.clientId, (q) => q.query(`DELETE FROM ai_conversations WHERE id = $1`, [id]));
  }
}
