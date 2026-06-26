import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { IsNull, LessThan, Repository } from 'typeorm';

import {
  DomainException,
  ErrorCode,
  generateOpaqueToken,
  hashToken,
  type AuthenticatedUser,
} from '../common';
import { type AppConfig } from '../config/configuration';
import { UsersService, type PublicUser } from '../users/users.service';

import type { AuthResponseDto } from './dto/auth-response.dto';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
import { GOOGLE_VERIFIER, type GoogleIdTokenVerifier } from './google-verifier';

interface JwtClaims {
  sub: string;
  email: string | null;
  jti: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(GOOGLE_VERIFIER) private readonly google: GoogleIdTokenVerifier,
    private readonly config: ConfigService<AppConfig>,
    private readonly jwt: JwtService,
    private readonly users: UsersService,
    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokens: Repository<RefreshTokenEntity>,
  ) {}

  async loginWithGoogle(rawIdToken: string): Promise<AuthResponseDto> {
    if (!rawIdToken || typeof rawIdToken !== 'string') {
      throw new DomainException(ErrorCode.InvalidRequest, 'idToken is required', 400);
    }

    let profile;
    try {
      profile = await this.google.verify(rawIdToken);
    } catch (err) {
      this.logger.warn(`Google verifyIdToken failed: ${(err as Error).message}`);
      throw new DomainException(ErrorCode.InvalidGoogleToken, 'Google rejected the ID token', 401);
    }

    if (!profile.email_verified) {
      this.logger.warn(`Google token sub=${profile.sub} has unverified email`);
    }

    const user = await this.users.findOrCreateFromGoogleProfile({
      sub: profile.sub,
      email: profile.email,
      name: profile.name ?? profile.email ?? 'Player',
      picture: profile.picture,
    });

    return this.issueNewSession(user.uid, /*familyId=*/ undefined);
  }

  async refresh(rawRefreshToken: string): Promise<AuthResponseDto> {
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
      throw new DomainException(ErrorCode.InvalidRequest, 'refreshToken is required', 400);
    }

    // We can't index by hash (argon2 hashes are unique per row) so we fetch
    // all non-revoked rows and verify each. With normal refresh volume this
    // is fine; v2 may swap to a deterministic hash (HMAC) if scale demands.
    const candidates = await this.refreshTokens.find({
      where: { revokedAt: IsNull() },
    });
    const matched = await this.findByToken(rawRefreshToken, candidates);

    if (!matched) {
      // Token not active. Could be expired/revoked/unknown. Check if it
      // matches a *revoked* row → reuse detection → family kill.
      const revokedCandidates = await this.refreshTokens.find();
      const stolen = await this.findByToken(rawRefreshToken, revokedCandidates);
      if (stolen?.revokedAt) {
        this.logger.warn(`Refresh token reuse detected; revoking family ${stolen.familyId}`);
        await this.refreshTokens.update(
          { familyId: stolen.familyId, revokedAt: IsNull() },
          { revokedAt: new Date() },
        );
      }
      throw new DomainException(
        ErrorCode.InvalidRefreshToken,
        'Refresh token is invalid or expired',
        401,
      );
    }

    if (matched.expiresAt.getTime() <= Date.now()) {
      await this.refreshTokens.update({ id: matched.id }, { revokedAt: new Date() });
      throw new DomainException(ErrorCode.InvalidRefreshToken, 'Refresh token has expired', 401);
    }

    const now = new Date();
    await this.refreshTokens.update({ id: matched.id }, { revokedAt: now, lastUsedAt: now });
    return this.issueNewSession(matched.userId, matched.familyId);
  }

  async logout(uid: string): Promise<void> {
    await this.refreshTokens.update(
      { userId: uid, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  async getMe(uid: string): Promise<PublicUser> {
    const user = await this.users.findById(uid);
    if (!user) {
      throw new DomainException(ErrorCode.Unauthenticated, 'User no longer exists', 401);
    }
    return UsersService.toPublic(user);
  }

  /** Best-effort cleanup of expired rows. Not on the hot path. */
  async purgeExpired(): Promise<number> {
    const result = await this.refreshTokens.delete({ expiresAt: LessThan(new Date()) });
    return result.affected ?? 0;
  }

  // ── private ───────────────────────────────────────────────────────────

  private async issueNewSession(uid: string, familyId?: string): Promise<AuthResponseDto> {
    const ttl = this.config.get('jwt.accessTtlSeconds', { infer: true }) as number;
    const refreshTtl = this.config.get('refresh.ttlSeconds', { infer: true }) as number;
    const secret = this.config.get('jwt.accessSecret', { infer: true }) as string;

    const user = await this.users.findById(uid);
    const email = user?.email ?? null;

    const jti = generateOpaqueToken(16);
    const accessToken = await this.jwt.signAsync({ sub: uid, email, jti } satisfies JwtClaims, {
      secret,
      expiresIn: ttl,
    });

    const rawRefresh = generateOpaqueToken();
    const tokenHash = await hashToken(rawRefresh);
    const newFamilyId = familyId ?? randomUUID();

    await this.refreshTokens.save(
      this.refreshTokens.create({
        userId: uid,
        familyId: newFamilyId,
        tokenHash,
        expiresAt: new Date(Date.now() + refreshTtl * 1000),
      }),
    );

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresIn: ttl,
      user: {
        id: uid,
        email,
        name: user?.name ?? 'Player',
        avatarUrl: user?.avatarUrl ?? null,
      },
    };
  }

  private async findByToken(
    raw: string,
    rows: RefreshTokenEntity[],
  ): Promise<RefreshTokenEntity | null> {
    for (const row of rows) {
      let ok = false;
      try {
        ok = await argon2.verify(row.tokenHash, raw);
      } catch {
        ok = false;
      }
      if (ok) return row;
    }
    return null;
  }
}

/** Re-export so consumers don't need to know where AuthenticatedUser lives. */
export type { AuthenticatedUser };
