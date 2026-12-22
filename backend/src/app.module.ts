import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { loadConfig } from './config/configuration';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { ClientsModule } from './clients/clients.module';
import { AuditModule } from './audit/audit.module';
import { ModelsModule } from './models/models.module';
import { EmbeddingsModule } from './embeddings/embeddings.module';
import { RagModule } from './rag/rag.module';
import { AdaptersModule } from './adapters/adapters.module';
import { DocumentsModule } from './documents/documents.module';
import { ToolsModule } from './tools/tools.module';
import { AiModule } from './ai/ai.module';
import { ReportsModule } from './reports/reports.module';
import { ActionsModule } from './actions/actions.module';

const rate = loadConfig().rateLimit;

@Module({
  imports: [
    ConfigModule,
    ThrottlerModule.forRoot([{ ttl: rate.ttlSeconds * 1000, limit: rate.limit }]),
    DatabaseModule,
    ClientsModule,
    AuthModule,
    AuditModule,
    ModelsModule,
    EmbeddingsModule,
    RagModule,
    AdaptersModule,
    DocumentsModule,
    ToolsModule,
    AiModule,
    ReportsModule,
    ActionsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
