import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Ctx, RequirePermissions } from '../auth/decorators';
import { PERMISSIONS } from '../auth/permissions';
import { RequestContext } from '../common/types';
import { ChatEvent, OrchestratorService } from '../ai/orchestrator.service';
import { ChatRequestDto, RenameConversationDto } from './chat.dto';
import { ConversationsService } from './conversations.service';

@ApiTags('chat')
@ApiBearerAuth()
@Controller('ai')
export class ChatController {
  constructor(
    private readonly orchestrator: OrchestratorService,
    private readonly conversations: ConversationsService,
  ) {}

  @Post('chat')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.CHAT)
  @ApiOperation({ summary: 'Ask the AI (waits for the complete answer)' })
  async chat(@Ctx() ctx: RequestContext, @Body() dto: ChatRequestDto) {
    const tools: { name: string; ok: boolean; summary?: string; error?: string }[] = [];
    const done = await this.orchestrator.run(ctx, dto, (e) => {
      if (e.type === 'tool_end') tools.push({ name: e.name, ok: e.ok, summary: e.summary, error: e.error });
    });
    return {
      conversationId: done.conversationId,
      messageId: done.messageId,
      answer: done.content,
      attachments: done.attachments,
      tools,
      model: done.model,
      durationMs: done.durationMs,
    };
  }

  @Post('chat/stream')
  @RequirePermissions(PERMISSIONS.CHAT)
  @ApiProduces('text/event-stream')
  @ApiOperation({
    summary: 'Ask the AI with a streamed answer (Server-Sent Events over POST)',
    description:
      'Events: start, tool_start, tool_end, attachments, token, done, error. Each event is `event: <type>` + `data: <json>`.',
  })
  async stream(@Ctx() ctx: RequestContext, @Body() dto: ChatRequestDto, @Req() req: Request, @Res() res: Response) {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // disable proxy buffering (nginx)
    res.flushHeaders();

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    const send = (e: ChatEvent) => {
      if (res.writableEnded) return;
      res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    };
    const heartbeat = setInterval(() => !res.writableEnded && res.write(': ping\n\n'), 15000);
    try {
      await this.orchestrator.run(ctx, dto, send, controller.signal);
    } catch (err) {
      send({ type: 'error', message: (err as Error).message });
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
    void req;
  }

  @Get('conversations')
  @RequirePermissions(PERMISSIONS.CHAT)
  @ApiOperation({ summary: "List the current user's conversations" })
  list(@Ctx() ctx: RequestContext, @Query('limit') limit?: string, @Query('offset') offset?: string, @Query('search') search?: string) {
    return this.conversations.list(ctx, { limit: Number(limit) || 50, offset: Number(offset) || 0, search });
  }

  @Get('conversations/:id')
  @RequirePermissions(PERMISSIONS.CHAT)
  @ApiOperation({ summary: 'Get a conversation with its messages' })
  async get(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    const conversation = await this.conversations.assertOwned(ctx, id);
    const messages = await this.conversations.messages(ctx, id);
    return { id: conversation.id, title: conversation.title, created_at: conversation.created_at, updated_at: conversation.updated_at, messages };
  }

  @Patch('conversations/:id')
  @RequirePermissions(PERMISSIONS.CHAT)
  rename(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RenameConversationDto) {
    return this.conversations.rename(ctx, id, dto.title);
  }

  @Delete('conversations/:id')
  @RequirePermissions(PERMISSIONS.CHAT)
  async remove(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.conversations.remove(ctx, id);
    return { deleted: true };
  }
}
