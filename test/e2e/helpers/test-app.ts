import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AppController } from '../../../src/app.controller';
import { AuthController } from '../../../src/auth/auth.controller';
import { AuthService } from '../../../src/auth/auth.service';
import { RefreshTokenEntity } from '../../../src/auth/entities/refresh-token.entity';
import { GOOGLE_VERIFIER, GoogleIdTokenVerifier } from '../../../src/auth/google-verifier';
import { JwtStrategy } from '../../../src/auth/strategies/jwt.strategy';
import { HttpExceptionFilter, JwtAuthGuard, LoggingInterceptor } from '../../../src/common';
import { configuration } from '../../../src/config/configuration';
import { envValidationSchema } from '../../../src/config/env.validation';
import { UserEntity } from '../../../src/users/entities/user.entity';
import { UsersModule } from '../../../src/users/users.module';

export interface BuiltApp {
  app: INestApplication;
  verifier: jest.Mocked<GoogleIdTokenVerifier>;
  cleanup: () => Promise<void>;
}

/**
 * Builds a Nest test app backed by a real Postgres DB.
 *
 * Prerequisites for `pnpm run test:e2e`:
 *   docker compose up -d postgres   # DATABASE_URL defaults to localhost:5432
 *
 * The app is wired the same way as production, with two exceptions:
 *   - `GOOGLE_VERIFIER` is replaced with a jest mock (no Google calls)
 *   - CORS origins default to `http://localhost`
 */
export async function buildTestApp(envOverrides: Record<string, string> = {}): Promise<BuiltApp> {
  process.env = {
    ...process.env,
    NODE_ENV: 'test',
    PORT: '0',
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://yaniv:yaniv@localhost:5432/yaniv',
    JWT_ACCESS_SECRET: 'test-secret-with-at-least-32-bytes-of-length',
    JWT_ACCESS_TTL_SECONDS: '900',
    REFRESH_TOKEN_TTL_SECONDS: '3600',
    GOOGLE_CLIENT_IDS: 'test-client-id',
    CORS_ORIGINS: 'http://localhost',
    ...envOverrides,
  };

  const verifier: jest.Mocked<GoogleIdTokenVerifier> = {
    verify: jest.fn(),
  };

  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        load: [configuration],
        validationSchema: envValidationSchema,
        validationOptions: { abortEarly: false },
      }),
      ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
      TypeOrmModule.forRoot({
        type: 'postgres',
        url: process.env.DATABASE_URL,
        entities: [UserEntity, RefreshTokenEntity],
        synchronize: true, // test-only — never true in production
        dropSchema: true,
        logging: false,
      }),
      PassportModule,
      UsersModule,
      TypeOrmModule.forFeature([RefreshTokenEntity]),
      JwtModule.register({
        secret: process.env.JWT_ACCESS_SECRET,
        signOptions: { expiresIn: parseInt(process.env.JWT_ACCESS_TTL_SECONDS ?? '900', 10) },
      }),
    ],
    controllers: [AppController, AuthController],
    providers: [
      AuthService,
      JwtStrategy,
      { provide: GOOGLE_VERIFIER, useValue: verifier },
      { provide: APP_FILTER, useClass: HttpExceptionFilter },
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
      { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    ],
  }).compile();

  const app = moduleRef.createNestApplication({ bufferLogs: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  await app.init();

  return {
    app,
    verifier,
    cleanup: async () => {
      await app.close();
    },
  };
}
