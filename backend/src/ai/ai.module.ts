import { Global, Module } from '@nestjs/common';
import { ChatController } from '../chat/chat.controller';
import { ChatModule } from '../chat/chat.module';
import { DocumentsModule } from '../documents/documents.module';
import { OrchestratorService } from './orchestrator.service';
import { StatusController } from './status.controller';

@Global()
@Module({
  imports: [ChatModule, DocumentsModule],
  controllers: [StatusController, ChatController],
  providers: [OrchestratorService],
  exports: [OrchestratorService],
})
export class AiModule {}
