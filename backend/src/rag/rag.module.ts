import { Global, Module } from '@nestjs/common';
import { RagService } from './rag.service';
import { VectorStoreService } from './vector-store.service';

@Global()
@Module({ providers: [VectorStoreService, RagService], exports: [VectorStoreService, RagService] })
export class RagModule {}
