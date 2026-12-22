import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, Matches } from 'class-validator';
import type { Request, Response } from 'express';
import { Ctx, Public, RequirePermissions } from '../auth/decorators';
import { AuthService } from '../auth/auth.service';
import { PERMISSIONS, hasPermission } from '../auth/permissions';
import { PERIODS, Period } from '../common/dates';
import { RequestContext } from '../common/types';
import { verifyDownload } from './download-token';
import { ReportsService } from './reports.service';

class GenerateReportDto {
  @IsString() type: string;
  @IsIn(['pdf', 'xlsx']) format: 'pdf' | 'xlsx';
  @IsOptional() @IsIn(PERIODS) period?: Period;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsBoolean() includeAiSummary?: boolean;
}

@ApiTags('reports')
@ApiBearerAuth()
@Controller('ai/reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly auth: AuthService,
  ) {}

  @Post()
  @RequirePermissions(PERMISSIONS.REPORTS)
  @ApiOperation({ summary: 'Generate a PDF or Excel report from live ERP data' })
  generate(@Ctx() ctx: RequestContext, @Body() dto: GenerateReportDto) {
    return this.reports.generate(ctx, dto);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.REPORTS)
  @ApiOperation({ summary: 'List generated reports' })
  list(@Ctx() ctx: RequestContext) {
    return this.reports.list(ctx);
  }

  @Get('types')
  @RequirePermissions(PERMISSIONS.REPORTS)
  @ApiOperation({ summary: 'Available report types' })
  types() {
    return this.reports.definitions();
  }

  /** Accepts either a signed ?token= (links in chat) or normal authentication. */
  @Public()
  @Get(':id/download')
  @ApiOperation({ summary: 'Download a generated report (signed token or authenticated)' })
  async download(@Param('id', ParseUUIDPipe) id: string, @Query('token') token: string | undefined, @Req() req: Request, @Res() res: Response) {
    let clientId: string;
    if (token) {
      const verified = verifyDownload(token, id);
      if (!verified) throw new UnauthorizedException('Download link is invalid or expired');
      clientId = verified.clientId;
    } else {
      const ctx = await this.auth.authenticate(req);
      if (!hasPermission(ctx.permissions, PERMISSIONS.REPORTS)) throw new UnauthorizedException('Missing permission: ai.reports');
      clientId = ctx.clientId;
    }
    const file = await this.reports.file(clientId, id);
    res.setHeader('Content-Type', file.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.sendFile(file.filePath, (err) => {
      if (err && !res.headersSent) res.status(404).json(new NotFoundException('Report file missing').getResponse());
    });
  }
}
