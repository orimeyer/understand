import { randomUUID } from 'node:crypto';

import { BeforeInsert, Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A single refresh token family member. Token values are never stored — only
 * the argon2id hash. A family is the chain of refreshes from a single login;
 * if any revoked token is re-presented, the whole family is revoked (this
 * is the standard "refresh token reuse detection" pattern).
 *
 * The id is generated app-side (randomUUID) to avoid needing the `uuid-ossp`
 * or `pgcrypto` extension on the DB.
 */
@Entity({ name: 'refresh_tokens' })
@Index('idx_refresh_user', ['userId'])
@Index('idx_refresh_family', ['familyId'])
export class RefreshTokenEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: string;

  @Column({ type: 'varchar', length: 64 })
  userId!: string;

  @Column({ type: 'uuid' })
  familyId!: string;

  @Column({ type: 'text' })
  tokenHash!: string;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt!: Date | null;

  @BeforeInsert()
  ensureId?(): void {
    if (!this.id) this.id = randomUUID();
  }
}
