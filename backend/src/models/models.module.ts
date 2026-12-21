import { Global, Module } from '@nestjs/common';
import { LLM_PROVIDER } from './llm.types';
import { OllamaProvider } from './ollama.provider';

@Global()
@Module({
  providers: [OllamaProvider, { provide: LLM_PROVIDER, useExisting: OllamaProvider }],
  exports: [LLM_PROVIDER],
})
export class ModelsModule {}
