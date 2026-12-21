import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppConfig } from './config/configuration';
import { AllExceptionsFilter } from './common/http-exception.filter';

/** Shared app setup used by main.ts and the e2e tests. */
export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  app.setGlobalPrefix(config.apiPrefix);
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({
    origin: config.corsOrigins.includes('*') ? true : config.corsOrigins,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key', 'x-client-id', 'x-user-id', 'x-user-permissions', 'x-user-roles', 'x-request-id', 'x-admin-key'],
  });
  app.useBodyParser('json', { limit: '2mb' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidUnknownValues: false }));
  app.useGlobalFilters(new AllExceptionsFilter());

  const doc = new DocumentBuilder()
    .setTitle('ERP Personal AI API')
    .setDescription(
      'Private, local AI engine for ERP/CRM portals. Authenticate with `x-api-key` (client portal backend) or `Authorization: Bearer <Supabase JWT>` + `x-client-id`.',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'api-key')
    .build();
  SwaggerModule.setup(`${config.apiPrefix}/docs`, app, SwaggerModule.createDocument(app, doc), {
    jsonDocumentUrl: `${config.apiPrefix}/docs-json`,
  });
}
