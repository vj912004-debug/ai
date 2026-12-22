import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import type { Response } from 'express';
import { Ctx, RequirePermissions } from '../auth/decorators';
import { PERMISSIONS } from '../auth/permissions';
import { RequestContext } from '../common/types';
import { RagService } from '../rag/rag.service';
import { DocumentsService, UploadedFileLike } from './documents.service';

class QueryDocumentsDto {
  @IsString() @MaxLength(2000) question: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) topK?: number;
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) documentIds?: string[];
}

class AnalyzeDto {
  @IsOptional() @IsString() @MaxLength(2000) question?: string;
}

@ApiTags('documents')
@ApiBearerAuth()
@Controller('ai/documents')
export class DocumentsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly rag: RagService,
  ) {}

  @Post()
  @RequirePermissions(PERMISSIONS.DOCUMENTS_WRITE)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        title: { type: 'string' },
        category: { type: 'string', example: 'sop' },
        tags: { type: 'string', example: 'quality,iso' },
        wait: { type: 'string', example: 'true' },
      },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Upload a document (PDF, Excel, CSV, XML, text, image) and index it for RAG' })
  upload(
    @Ctx() ctx: RequestContext,
    @UploadedFile() file: UploadedFileLike,
    @Body() body: { title?: string; category?: string; tags?: string; wait?: string },
  ) {
    const tags = (body.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean);
    return this.documents.upload(ctx, file, { title: body.title, category: body.category, tags }, body.wait !== 'false');
  }

  @Post('query')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.DOCUMENTS_READ)
  @ApiOperation({ summary: 'Ask a question answered from uploaded documents (RAG) with sources' })
  query(@Ctx() ctx: RequestContext, @Body() dto: QueryDocumentsDto) {
    return this.rag.answer(ctx, dto.question, { topK: dto.topK, documentIds: dto.documentIds });
  }

  @Get()
  @RequirePermissions(PERMISSIONS.DOCUMENTS_READ)
  @ApiOperation({ summary: 'List documents' })
  list(@Ctx() ctx: RequestContext, @Query('search') search?: string, @Query('category') category?: string) {
    return this.documents.list(ctx, { search, category });
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.DOCUMENTS_READ)
  get(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.get(ctx, id);
  }

  @Get(':id/download')
  @RequirePermissions(PERMISSIONS.DOCUMENTS_READ)
  async download(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const f = await this.documents.originalPath(ctx, id);
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(f.filename)}"`);
    res.sendFile(f.filePath, (err) => {
      if (err && !res.headersSent) res.status(404).json({ message: 'File not found' });
    });
  }

  @Post(':id/analyze')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.DOCUMENTS_READ)
  @ApiOperation({ summary: 'Profile + AI summary of a document' })
  analyze(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AnalyzeDto) {
    return this.documents.analyze(ctx, id, dto.question);
  }

  @Post(':id/extract-invoice')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.DOCUMENTS_READ)
  @ApiOperation({ summary: 'Extract invoice fields with validation checks' })
  extractInvoice(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.extractInvoice(ctx, id);
  }

  @Post(':id/reindex')
  @RequirePermissions(PERMISSIONS.DOCUMENTS_WRITE)
  @ApiOperation({ summary: 'Re-extract and re-embed a document (e.g. after Ollama comes online)' })
  reindex(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.reindex(ctx, id);
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.DOCUMENTS_WRITE)
  async remove(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.documents.remove(ctx, id);
    return { deleted: true };
  }
}
