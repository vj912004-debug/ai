import 'reflect-metadata';
import * as dotenv from 'dotenv';
import * as path from 'path';
// Load backend/.env, then the repository root .env (root wins only for unset vars).
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { configureApp } from './bootstrap';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  const config = app.get<AppConfig>(APP_CONFIG);
  configureApp(app, config);
  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
  const logger = new Logger('Bootstrap');
  logger.log(`ERP Personal AI API on http://${config.host}:${config.port}/api (docs: /api/docs)`);
  logger.log(`Mode: ${config.deploymentMode} | auth: ${config.auth.mode} | model: ${config.ollama.chatModel} @ ${config.ollama.baseUrl}`);
  if (config.auth.mode === 'dev') logger.warn('AUTH_MODE=dev: requests without credentials use the dev client. Never use in production.');
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Failed to start:', err);
  process.exit(1);
});
