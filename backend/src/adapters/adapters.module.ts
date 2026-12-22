import { Global, Module } from '@nestjs/common';
import { AdapterFactoryService } from './adapter-factory.service';
import { registerCustomAdapters } from './custom';

registerCustomAdapters();

@Global()
@Module({ providers: [AdapterFactoryService], exports: [AdapterFactoryService] })
export class AdaptersModule {}
