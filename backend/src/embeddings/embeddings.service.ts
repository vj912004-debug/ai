import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { AppError } from '../common/errors';
import { LLM_PROVIDER, LlmProvider } from '../models/llm.types';

/** Local embeddings via the configured provider (default: Ollama + nomic-embed-text). */
@Injectable()
export class EmbeddingsService {
  constructor(
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  get dimensions(): number {
    return this.config.ollama.embeddingDimensions;
  }

  get model(): string {
    return this.config.ollama.embeddingModel;
  }

  async embed(texts: string[], batchSize = 16): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize).map((t) => t.slice(0, 8000));
      const vectors = await this.llm.embed(batch);
      for (const v of vectors) {
        if (v.length !== this.dimensions) {
          throw new AppError(
            `Embedding model "${this.model}" returned ${v.length} dimensions but EMBEDDING_DIMENSIONS=${this.dimensions}. ` +
              'Update the env var and the vector column (see database/migrations).',
          );
        }
        out.push(v);
      }
    }
    return out;
  }

  async embedOne(text: string): Promise<number[]> {
    return (await this.embed([text]))[0];
  }
}

/** pgvector literal: '[0.1,0.2,...]' */
export function toVectorLiteral(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x : 0)).join(',')}]`;
}
