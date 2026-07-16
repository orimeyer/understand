import 'reflect-metadata';

import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common';
import { type AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: false,
  });

  const config = app.get(ConfigService<AppConfig>);

  // Security headers — disable CSP for the Swagger UI to work.
  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );

  // CORS — explicit allowlist. No wildcard in production.
  const origins = config.get('cors.origins', { infer: true }) as string[];
  const isDev = config.get('nodeEnv') === 'development';
  app.enableCors({
    // In development, allow any origin (Flutter web dev server uses dynamic ports).
    // In production, only the explicit allowlist is accepted.
    origin: isDev ? true : (origins.length > 0 ? origins : false),
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    credentials: false,
  });

  // Validation — reject unknown fields, strip non-whitelisted ones, coerce types.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      stopAtFirstError: false,
    }),
  );

  // Global error filter — turns every throw into the frontend's envelope shape.
  app.useGlobalFilters(new HttpExceptionFilter());

  // URI versioning off for v1 — breaking changes will move to /v2/*.
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  // Swagger UI in non-production only.
  if (config.get('nodeEnv') !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Yaniv Online API')
      .setDescription('Auth, lobbies, rooms, and game endpoints (v1 ships auth only).')
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    const doc = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, doc);
  }

  app.useWebSocketAdapter(new WsAdapter(app));

  const port = config.get('port', { infer: true }) as number;
  await app.listen(port);

  // eslint-disable-next-line no-console
  console.log(`Yaniv API listening on http://0.0.0.0:${String(port)} (${config.get('nodeEnv')})`);
}

bootstrap().catch((err: unknown) => {
  // eslint-disable-next-line no-console
  console.error('Fatal during bootstrap:', err);
  process.exit(1);
});
