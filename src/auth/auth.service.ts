import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import { Model } from 'mongoose';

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
import { RefreshToken, RefreshTokenDocument } from './entities/refresh-token.entity';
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
    @InjectModel(RefreshToken.name) private readonly refreshTokens: Model<RefreshTokenDocument>,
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

    await this.users.updateLastLogin(user.uid);

    return this.issueNewSession(user.uid, /*familyId=*/ undefined);
  }

  async refresh(rawRefreshToken: string): Promise<AuthResponseDto> {
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
      throw new DomainException(ErrorCode.InvalidRequest, 'refreshToken is required', 400);
    }

    const candidates = await this.refreshTokens.find({ revokedAt: null }).exec();
    const matched = await this.findByToken(rawRefreshToken, candidates);

    if (!matched) {
      const revokedCandidates = await this.refreshTokens.find().exec();
      const stolen = await this.findByToken(rawRefreshToken, revokedCandidates);
      if (stolen?.revokedAt) {
        this.logger.warn(`Refresh token reuse detected; revoking family ${stolen.familyId}`);
        await this.refreshTokens
          .updateMany({ familyId: stolen.familyId, revokedAt: null }, { revokedAt: new Date() })
          .exec();
      }
      throw new DomainException(
        ErrorCode.InvalidRefreshToken,
        'Refresh token is invalid or expired',
        401,
      );
    }

    if (matched.expiresAt.getTime() <= Date.now()) {
      await this.refreshTokens.updateOne({ _id: matched._id }, { revokedAt: new Date() }).exec();
      throw new DomainException(ErrorCode.InvalidRefreshToken, 'Refresh token has expired', 401);
    }

    const now = new Date();
    await this.refreshTokens
      .updateOne({ _id: matched._id }, { revokedAt: now, lastUsedAt: now })
      .exec();
    return this.issueNewSession(matched.userId, matched.familyId);
  }

  async logout(uid: string): Promise<void> {
    await this.refreshTokens
      .updateMany({ userId: uid, revokedAt: null }, { revokedAt: new Date() })
      .exec();
  }

  async getMe(uid: string): Promise<PublicUser> {
    const user = await this.users.findById(uid);
    if (!user) {
      throw new DomainException(ErrorCode.Unauthenticated, 'User no longer exists', 401);
    }
    return UsersService.toPublic(user);
  }

  async updateProfile(uid: string, patch: { name?: string; phone?: string }): Promise<PublicUser> {
    const user = await this.users.updateProfile(uid, patch);
    if (!user) {
      throw new DomainException(ErrorCode.Unauthenticated, 'User no longer exists', 401);
    }
    return UsersService.toPublic(user);
  }

  async purgeExpired(): Promise<number> {
    const result = await this.refreshTokens.deleteMany({ expiresAt: { $lt: new Date() } }).exec();
    return result.deletedCount ?? 0;
  }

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

    await this.refreshTokens.create({
      userId: uid,
      familyId: newFamilyId,
      tokenHash,
      expiresAt: new Date(Date.now() + refreshTtl * 1000),
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresIn: ttl,
      user: {
        id: uid,
        email,
        name: user?.name ?? 'Player',
        phone: user?.phone ?? null,
        avatarUrl: user?.avatarUrl ?? null,
      },
    };
  }

  private async findByToken(
    raw: string,
    rows: RefreshTokenDocument[],
  ): Promise<RefreshTokenDocument | null> {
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

export type { AuthenticatedUser };
