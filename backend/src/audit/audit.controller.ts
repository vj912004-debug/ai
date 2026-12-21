import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermissions } from '../auth/decorators';
import { PERMISSIONS } from '../auth/permissions';
import { RequestContext } from '../common/types';
import { AuditService } from './audit.service';

@ApiTags('activity')
@ApiBearerAuth()
@Controller('ai/activity')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ACTIVITY_READ)
  @ApiOperation({ summary: 'AI activity log for the current client' })
  list(@Ctx() ctx: RequestContext, @Query('limit') limit?: string, @Query('offset') offset?: string) {
    return this.audit.list(ctx, Number(limit) || 100, Number(offset) || 0);
  }
}
