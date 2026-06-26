import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * v1 schema: users + refresh_tokens. Designed to match the entities in
 * `src/users/entities/user.entity.ts` and `src/auth/entities/refresh-token.entity.ts`.
 *
 * Forward-only — never edit a migration that's been run in production;
 * add a new one instead.
 */
export class Init1719000000000 implements MigrationInterface {
  name = 'Init1719000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "uid"         varchar(64)  NOT NULL,
        "email"       varchar(320),
        "name"        varchar(120) NOT NULL,
        "avatarUrl"   varchar(1024),
        "provider"    varchar(32)  NOT NULL DEFAULT 'google.com',
        "createdAt"   timestamptz  NOT NULL DEFAULT now(),
        "updatedAt"   timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT "pk_users" PRIMARY KEY ("uid")
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_users_email" ON "users" ("email")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "refresh_tokens" (
        "id"          uuid         NOT NULL,
        "userId"      varchar(64)  NOT NULL,
        "familyId"    uuid         NOT NULL,
        "tokenHash"   text         NOT NULL,
        "expiresAt"   timestamptz  NOT NULL,
        "revokedAt"   timestamptz,
        "createdAt"   timestamptz  NOT NULL DEFAULT now(),
        "lastUsedAt"  timestamptz,
        CONSTRAINT "pk_refresh_tokens" PRIMARY KEY ("id"),
        CONSTRAINT "fk_refresh_user"
          FOREIGN KEY ("userId") REFERENCES "users"("uid") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_refresh_user" ON "refresh_tokens" ("userId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_refresh_family" ON "refresh_tokens" ("familyId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "refresh_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
  }
}
