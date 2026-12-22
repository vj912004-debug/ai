import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { Ctx, RequirePermissions } from '../auth/decorators';
import { PERMISSIONS } from '../auth/permissions';
import { RequestContext } from '../common/types';
import { ActionsService } from './actions.service';

class ProposeDto {
  @IsString() @MaxLength(100) actionType: string;
  @IsString() @MaxLength(2000) description: string;
  @IsOptional() @IsObject() payload?: Record<string, unknown>;
}

class DecisionDto {
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

@ApiTags('approvals')
@ApiBearerAuth()
@Controller('ai/actions')
export class ActionsController {
  constructor(private readonly actions: ActionsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.CHAT)
  @ApiOperation({ summary: 'List proposed data changes awaiting / after human approval' })
  list(@Ctx() ctx: RequestContext, @Query('status') status?: string) {
    return this.actions.list(ctx, status);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.CHAT)
  @ApiOperation({ summary: 'Propose a data change (never executed without approval)' })
  propose(@Ctx() ctx: RequestContext, @Body() dto: ProposeDto) {
    return this.actions.propose(ctx, dto.actionType, dto.description, dto.payload ?? {});
  }

  @Post(':id/approve')
  @RequirePermissions(PERMISSIONS.ACTIONS_APPROVE)
  approve(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) {
    return this.actions.decide(ctx, id, 'approved', dto.note);
  }

  @Post(':id/reject')
  @RequirePermissions(PERMISSIONS.ACTIONS_APPROVE)
  reject(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) {
    return this.actions.decide(ctx, id, 'rejected', dto.note);
  }
}
