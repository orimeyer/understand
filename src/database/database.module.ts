import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { type AppConfig } from '../config/configuration';

/**
 * Async-initialised TypeORM root. We never use `synchronize: true` — schema
 * changes always flow through migrations (`pnpm run migration:generate`).
 *
 * SSL: auto-enable for any non-localhost connection. Local docker-compose
 * runs plaintext over the docker network.
 */
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig>) => {
        const url = config.get('database.url', { infer: true }) as string;
        const isLocal = /localhost|127\.0\.0\.1|postgres(:|$)/.test(url);

        return {
          type: 'postgres',
          url,
          autoLoadEntities: true,
          synchronize: false,
          // Run migrations from inside the app on boot in dev/test; in prod
          // migrations are operator-driven (`pnpm run migration:run`).
          migrationsRun: config.get('nodeEnv', { infer: true }) !== 'production',
          migrations: [__dirname + '/migrations/*.{ts,js}'],
          ssl: isLocal ? false : { rejectUnauthorized: false },
          logging:
            config.get('nodeEnv') === 'development' ? ['error', 'warn', 'migration'] : ['error'],
        };
      },
    }),
  ],
})
export class DatabaseModule {}
