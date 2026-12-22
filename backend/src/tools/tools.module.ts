import { Global, Module, OnModuleInit } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module';
import { DocumentsService } from '../documents/documents.service';
import { RagService } from '../rag/rag.service';
import { buildDocumentTools } from './document.tools';
import { ToolRegistryService } from './tool-registry.service';
import { ToolExecutorService } from './tool-executor.service';

@Global()
@Module({
  imports: [DocumentsModule],
  providers: [ToolRegistryService, ToolExecutorService],
  exports: [ToolRegistryService, ToolExecutorService],
})
export class ToolsModule implements OnModuleInit {
  constructor(
    private readonly registry: ToolRegistryService,
    private readonly rag: RagService,
    private readonly documents: DocumentsService,
  ) {}

  onModuleInit(): void {
    for (const t of buildDocumentTools(this.rag, this.documents)) this.registry.register(t);
  }
}
