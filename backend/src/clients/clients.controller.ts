import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsIn, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AdminOnly } from '../auth/decorators';
import { AdapterFactoryService } from '../adapters/adapter-factory.service';
import { ClientConfig } from './client-config';
import { ClientsService } from './clients.service';

class CreateClientDto {
  @Matches(/^[a-z0-9][a-z0-9_-]{1,62}$/) slug: string;
  @IsString() @MaxLength(200) name: string;
  @IsOptional() @IsObject() config?: ClientConfig;
}

class UpdateClientDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsIn(['active', 'suspended']) status?: 'active' | 'suspended';
  @IsOptional() @IsObject() config?: ClientConfig;
}

class CreateApiKeyDto {
  @IsString() @MaxLength(100) name: string;
  @IsArray() @IsString({ each: true }) permissions: string[];
  @IsOptional() @IsString() expiresAt?: string;
}

class UpsertMemberDto {
  @IsString() userId: string;
  @IsString() role: string;
  @IsOptional() @IsArray() @IsString({ each: true }) permissions?: string[];
  @IsOptional() @IsString() email?: string;
}

/** Provisioning API for the engine operator (you). Protected by ADMIN_API_KEY. */
@ApiTags('admin')
@ApiHeader({ name: 'x-admin-key', required: true })
@AdminOnly()
@Controller('admin/clients')
export class ClientsController {
  constructor(
    private readonly clients: ClientsService,
    private readonly adapters: AdapterFactoryService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List clients' })
  list() {
    return this.clients.list();
  }

  @Post()
  @ApiOperation({ summary: 'Create a client (tenant)' })
  create(@Body() dto: CreateClientDto) {
    return this.clients.create(dto.slug, dto.name, dto.config ?? {});
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update client name, status or adapter config' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateClientDto) {
    return this.clients.update(id, dto);
  }

  @Get(':id/health')
  @ApiOperation({ summary: 'Check the client data sources and configured domains' })
  async health(@Param('id', ParseUUIDPipe) id: string) {
    return this.adapters.health(await this.clients.get(id));
  }

  @Get(':id/api-keys')
  listKeys(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.listApiKeys(id);
  }

  @Post(':id/api-keys')
  @ApiOperation({ summary: 'Create an API key (returned once)' })
  createKey(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateApiKeyDto) {
    return this.clients.createApiKey(id, dto.name, dto.permissions, dto.expiresAt);
  }

  @Delete(':id/api-keys/:keyId')
  async revokeKey(@Param('id', ParseUUIDPipe) id: string, @Param('keyId', ParseUUIDPipe) keyId: string) {
    await this.clients.revokeApiKey(id, keyId);
    return { revoked: true };
  }

  @Post(':id/users')
  @ApiOperation({ summary: 'Grant a Supabase user access to this client' })
  async upsertMember(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpsertMemberDto) {
    await this.clients.upsertMember(id, dto.userId, dto.role, dto.permissions ?? [], dto.email);
    return { ok: true };
  }

  @Delete(':id/users/:userId')
  async removeMember(@Param('id', ParseUUIDPipe) id: string, @Param('userId') userId: string) {
    await this.clients.removeMember(id, userId);
    return { ok: true };
  }
}
