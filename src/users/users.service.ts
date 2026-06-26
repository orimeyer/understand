import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { UserEntity } from './entities/user.entity';

export interface GoogleProfile {
  /** Google subject (`sub` claim) — globally unique user id. */
  sub: string;
  email: string | null;
  name: string;
  picture: string | null;
}

export interface PublicUser {
  id: string;
  email: string | null;
  name: string;
  avatarUrl: string | null;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
  ) {}

  /**
   * Upserts a user from a verified Google profile. Updates `name` and
   * `avatarUrl` on every login (Google allows users to change them) but
   * never overwrites a previously-seen email with `null` (would lock the
   * user out of any future email-based flows).
   */
  async findOrCreateFromGoogleProfile(profile: GoogleProfile): Promise<UserEntity> {
    const existing = await this.users.findOne({ where: { uid: profile.sub } });

    if (existing) {
      existing.name = profile.name;
      existing.avatarUrl = profile.picture;
      if (profile.email) existing.email = profile.email;
      return this.users.save(existing);
    }

    const user = this.users.create({
      uid: profile.sub,
      email: profile.email,
      name: profile.name,
      avatarUrl: profile.picture,
      provider: 'google.com',
    });
    return this.users.save(user);
  }

  async findById(uid: string): Promise<UserEntity | null> {
    return this.users.findOne({ where: { uid } });
  }

  /**
   * Projection safe to return to clients. NEVER includes internal columns.
   */
  static toPublic(user: UserEntity): PublicUser {
    return {
      id: user.uid,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
    };
  }
}
