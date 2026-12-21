import { Global, Module } from '@nestjs/common';
import { AdapterFactoryService } from './adapter-factory.service';

@Global()
@Module({ providers: [AdapterFactoryService], exports: [AdapterFactoryService] })
export class AdaptersModule {}
