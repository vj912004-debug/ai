import { Controller, Get, Inject } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { Ctx, Public } from '../auth/decorators';
import { RequestContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { LLM_PROVIDER, LlmProvider } from '../models/llm.types';
import { ClientsService } from '../clients/clients.service';
import { AdapterFactoryService } from '../adapters/adapter-factory.service';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { DEFAULT_SUGGESTED_QUESTIONS } from './prompts';

@ApiTags('status')
@Controller()
export class StatusController {
  constructor(
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly adapters: AdapterFactoryService,
    private readonly registry: ToolRegistryService,
  ) {}

  @Public()
  @Get('health')
  @ApiOperation({ summary: 'Liveness probe (no details)' })
  health() {
    return { status: 'ok', time: new Date().toISOString() };
  }

  @ApiBearerAuth()
  @Get('ai/status')
  @ApiOperation({ summary: 'Model, database and client connection status for the current user' })
  async status(@Ctx() ctx: RequestContext) {
    const [model, database, client] = await Promise.all([this.llm.status(), this.db.ping(), this.clients.get(ctx.clientId)]);
    const adapterHealth = await this.adapters.health(client).catch((err: Error) => ({ dataSources: {}, domains: [], errors: [err.message] }));
    const tools = this.registry.available(ctx.permissions, this.adapters.adapters(client), client.config ?? {});
    return {
      status: model.reachable && model.chatModel.available && database.ok ? 'ready' : model.reachable && database.ok ? 'degraded' : 'offline',
      deploymentMode: this.config.deploymentMode,
      model,
      database,
      client: {
        id: client.id,
        slug: client.slug,
        name: client.config.companyName ?? client.name,
        timezone: client.config.timezone ?? process.env.DEFAULT_TIMEZONE ?? 'UTC',
        currency: client.config.currency ?? process.env.DEFAULT_CURRENCY ?? 'USD',
        domains: adapterHealth.domains,
        dataSources: adapterHealth.dataSources,
        configErrors: adapterHealth.errors,
      },
      user: { id: ctx.userId, email: ctx.userEmail, authMethod: ctx.authMethod, permissions: [...ctx.permissions].sort() },
      tools: tools.map((t) => ({ name: t.name, description: t.description })),
      suggestedQuestions: client.config.suggestedQuestions ?? DEFAULT_SUGGESTED_QUESTIONS,
      checkedAt: new Date().toISOString(),
    };
  }
}
