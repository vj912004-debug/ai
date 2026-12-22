import { Module } from '@nestjs/common';
import { ConversationsService } from './conversations.service';

/** Conversation persistence. The ChatController is registered by AiModule (it needs the orchestrator). */
@Module({ providers: [ConversationsService], exports: [ConversationsService] })
export class ChatModule {}
