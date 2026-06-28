import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Authenticated user. `uid` is the Google subject (`sub` claim from the ID
 * token) — stable, opaque, never re-issued. Email is nullable: Google tokens
 * don't always include it (depends on scopes & user consent).
 */
@Entity({ name: 'users' })
@Index('idx_users_email', ['email'])
export class UserEntity {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  uid!: string;

  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 1024, nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'varchar', length: 32 })
  provider!: 'google.com';

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
