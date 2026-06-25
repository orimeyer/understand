import 'reflect-metadata';

import { DataSource, DataSourceOptions } from 'typeorm';

import { RefreshTokenEntity } from './src/auth/entities/refresh-token.entity';
import { UserEntity } from './src/users/entities/user.entity';

/**
 * CLI entry point for TypeORM (`pnpm run migration:run` etc.). The runtime
 * app uses `TypeOrmModule.forRootAsync` from `src/database/database.module.ts`
 * — both share the same entity list and connection config.
 *
 * DATABASE_URL must be set in the environment; there is no .env loading here
 * (the CLI runs in a shell where env is already exported, e.g. via docker
 * compose exec).
 */
const options: DataSourceOptions = {
  type: 'postgres',
  url: process.env.DATABASE_URL ?? 'postgres://yaniv:yaniv@localhost:5432/yaniv',
  entities: [UserEntity, RefreshTokenEntity],
  migrations: [__dirname + '/src/database/migrations/*.{ts,js}'],
  synchronize: false,
  logging: ['error', 'warn', 'migration'],
};

export default new DataSource(options);