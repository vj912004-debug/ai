import { Module, OnModuleInit } from '@nestjs/common';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { buildReportTool } from './report.tool';

@Module({ controllers: [ReportsController], providers: [ReportsService], exports: [ReportsService] })
export class ReportsModule implements OnModuleInit {
  constructor(
    private readonly registry: ToolRegistryService,
    private readonly reports: ReportsService,
  ) {}

  onModuleInit(): void {
    this.registry.register(buildReportTool(this.reports));
  }
}
