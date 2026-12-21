import { Module, OnModuleInit } from '@nestjs/common';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { ActionsController } from './actions.controller';
import { ActionsService } from './actions.service';
import { buildProposeTool } from './propose.tool';

@Module({ controllers: [ActionsController], providers: [ActionsService], exports: [ActionsService] })
export class ActionsModule implements OnModuleInit {
  constructor(
    private readonly registry: ToolRegistryService,
    private readonly actions: ActionsService,
  ) {}

  onModuleInit(): void {
    this.registry.register(buildProposeTool(this.actions));
  }
}
