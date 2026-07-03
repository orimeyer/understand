import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import { Model } from 'mongoose';

import { DomainException, ErrorCode } from '../common';
import { UsersService } from '../users/users.service';

import { AuthService } from './auth.service';
import { RefreshToken, RefreshTokenDocument } from './entities/refresh-token.entity';
import { GOOGLE_VERIFIER, GoogleIdTokenVerifier } from './google-verifier';

interface FakeVerifierOpts {
  ok: boolean;
  profile?: {
    sub: string;
    email: string | null;
    email_verified?: boolean;
    name: string | null;
    picture: string | null;
  };
}

class FakeVerifier implements GoogleIdTokenVerifier {
  constructor(private readonly opts: FakeVerifierOpts) {}
  verify(_idToken: string) {
    if (!this.opts.ok) return Promise.reject(new Error('bad token'));
    return Promise.resolve({
      sub: this.opts.profile!.sub,
      email: this.opts.profile!.email,
      email_verified: this.opts.profile!.email_verified ?? true,
      name: this.opts.profile!.name,
      picture: this.opts.profile!.picture,
    });
  }
}

function buildServiceFixture() {
  const refreshTokens = {
    find: jest.fn(),
    create: jest.fn(async (data) => ({ ...data, _id: 'mock-id' }) as RefreshTokenDocument),
    updateOne: jest.fn(() => ({ exec: jest.fn(async () => ({ acknowledged: true })) })),
    updateMany: jest.fn(() => ({ exec: jest.fn(async () => ({ acknowledged: true })) })),
    deleteMany: jest.fn(() => ({ exec: jest.fn(async () => ({ deletedCount: 0 })) })),
  } as unknown as jest.Mocked<Model<RefreshTokenDocument>>;

  const config = {
    get: jest.fn((key: string) => {
      const map: Record<string, unknown> = {
        'jwt.accessSecret': 'unit-test-secret-with-enough-bytes-to-satisfy-min-32',
        'jwt.accessTtlSeconds': 900,
        'refresh.ttlSeconds': 3600,
      };
      return map[key];
    }),
  };

  const jwt = {
    signAsync: jest.fn(
      async (claims: object) => `jwt.${Buffer.from(JSON.stringify(claims)).toString('base64url')}`,
    ),
  } as unknown as JwtService;

  const verifierOpts: FakeVerifierOpts = {
    ok: true,
    profile: {
      sub: 'google-sub-1',
      email: 'alice@example.com',
      email_verified: true,
      name: 'Alice',
      picture: 'https://example.com/a.png',
    },
  };

  const usersService = {
    findOrCreateFromGoogleProfile: jest.fn(
      async (p: { sub: string; email: string | null; name: string; picture: string | null }) => {
        const user = {
          uid: p.sub,
          email: p.email,
          name: p.name,
          phone: null,
          avatarUrl: p.picture,
          provider: 'google.com',
        };
        (usersService.findById as jest.Mock).mockResolvedValue(user);
        return user;
      },
    ),
    findById: jest.fn(async () => null),
    updateProfile: jest.fn(async () => null),
    updateLastLogin: jest.fn(async () => undefined),
    toPublic: UsersService.toPublic,
  };

  return {
    verifierOpts,
    refreshTokens,
    jwt,
    config,
    usersService,
  };
}

async function buildAuthService(fixture: ReturnType<typeof buildServiceFixture>) {
  return Test.createTestingModule({
    providers: [
      AuthService,
      { provide: GOOGLE_VERIFIER, useValue: new FakeVerifier(fixture.verifierOpts) },
      { provide: ConfigService, useValue: fixture.config },
      { provide: JwtService, useValue: fixture.jwt },
      { provide: getModelToken(RefreshToken.name), useValue: fixture.refreshTokens },
      { provide: UsersService, useValue: fixture.usersService },
    ],
  })
    .compile()
    .then((m) => m.get(AuthService));
}

describe('AuthService', () => {
  describe('loginWithGoogle', () => {
    it('returns 200-shaped payload with access + refresh tokens', async () => {
      const f = buildServiceFixture();
      const svc = await buildAuthService(f);
      const result = await svc.loginWithGoogle('good-token');

      expect(result.accessToken).toMatch(/^jwt\./);
      expect(result.refreshToken).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(result.expiresIn).toBe(900);
      expect(result.user.id).toBe('google-sub-1');
      expect(result.user.email).toBe('alice@example.com');
      expect(f.refreshTokens.create).toHaveBeenCalledTimes(1);
    });

    it('throws InvalidRequest when idToken is missing', async () => {
      const f = buildServiceFixture();
      const svc = await buildAuthService(f);
      await expect(svc.loginWithGoogle('')).rejects.toMatchObject({
        code: ErrorCode.InvalidRequest,
      });
    });

    it('throws InvalidGoogleToken when verifier rejects', async () => {
      const f = buildServiceFixture();
      f.verifierOpts.ok = false;
      const svc = await buildAuthService(f);
      await expect(svc.loginWithGoogle('bad-token')).rejects.toMatchObject({
        code: ErrorCode.InvalidGoogleToken,
      });
    });
  });

  describe('refresh', () => {
    it('throws InvalidRequest when token missing', async () => {
      const f = buildServiceFixture();
      const svc = await buildAuthService(f);
      await expect(svc.refresh('')).rejects.toBeInstanceOf(DomainException);
    });

    it('rotates the token: old row revoked, new row in same family', async () => {
      const f = buildServiceFixture();
      const raw = 'opaque-refresh';
      const hash = await argon2.hash(raw);
      const familyId = 'family-abc';
      const rows = [
        {
          _id: 'r1',
          userId: 'u1',
          familyId,
          tokenHash: hash,
          expiresAt: new Date(Date.now() + 60_000),
          revokedAt: null,
          createdAt: new Date(),
          lastUsedAt: null,
        },
      ];
      (f.refreshTokens.find as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(rows),
      });
      (f.refreshTokens.find as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(rows),
      });

      const svc = await buildAuthService(f);
      const result = await svc.refresh(raw);

      expect(result.refreshToken).not.toBe(raw);
      expect(f.refreshTokens.updateOne).toHaveBeenCalledWith(
        { _id: 'r1' },
        expect.objectContaining({ revokedAt: expect.any(Date) }),
      );
      expect(f.refreshTokens.create).toHaveBeenCalledWith(
        expect.objectContaining({ familyId, userId: 'u1' }),
      );
    });

    it('rejects when token is unknown', async () => {
      const f = buildServiceFixture();
      (f.refreshTokens.find as jest.Mock).mockReturnValue({
        exec: jest.fn().mockResolvedValue([]),
      });
      const svc = await buildAuthService(f);
      await expect(svc.refresh('never-seen')).rejects.toMatchObject({
        code: ErrorCode.InvalidRefreshToken,
      });
    });

    it('rejects when token is expired', async () => {
      const f = buildServiceFixture();
      const raw = 'old';
      const hash = await argon2.hash(raw);
      const expiredRows = [
        {
          _id: 'r1',
          userId: 'u1',
          familyId: 'f1',
          tokenHash: hash,
          expiresAt: new Date(Date.now() - 1000),
          revokedAt: null,
          createdAt: new Date(),
          lastUsedAt: null,
        },
      ];
      (f.refreshTokens.find as jest.Mock).mockReturnValue({
        exec: jest.fn().mockResolvedValue(expiredRows),
      });
      const svc = await buildAuthService(f);
      await expect(svc.refresh(raw)).rejects.toMatchObject({
        code: ErrorCode.InvalidRefreshToken,
      });
      expect(f.refreshTokens.updateOne).toHaveBeenCalledWith(
        { _id: 'r1' },
        expect.objectContaining({ revokedAt: expect.any(Date) }),
      );
    });

    it('revokes the entire family when a revoked token is reused', async () => {
      const f = buildServiceFixture();
      const raw = 'leaked';
      const hash = await argon2.hash(raw);
      const revokedRow = {
        _id: 'r1',
        userId: 'u1',
        familyId: 'family-x',
        tokenHash: hash,
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date(Date.now() - 1000),
        createdAt: new Date(),
        lastUsedAt: null,
      };
      const emptyResult = { exec: jest.fn().mockResolvedValue([]) };
      const revokedResult = { exec: jest.fn().mockResolvedValue([revokedRow]) };
      (f.refreshTokens.find as jest.Mock)
        .mockReturnValueOnce(emptyResult)
        .mockReturnValueOnce(revokedResult);

      const svc = await buildAuthService(f);
      await expect(svc.refresh(raw)).rejects.toMatchObject({
        code: ErrorCode.InvalidRefreshToken,
      });
      expect(f.refreshTokens.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ familyId: 'family-x' }),
        expect.objectContaining({ revokedAt: expect.any(Date) }),
      );
    });
  });

  describe('logout', () => {
    it('revokes all active rows for the user', async () => {
      const f = buildServiceFixture();
      const svc = await buildAuthService(f);
      await svc.logout('u1');
      expect(f.refreshTokens.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'u1' }),
        expect.objectContaining({ revokedAt: expect.any(Date) }),
      );
    });
  });

  describe('getMe', () => {
    it('throws Unauthenticated when user is gone', async () => {
      const f = buildServiceFixture();
      const svc = await buildAuthService(f);
      await expect(svc.getMe('missing')).rejects.toMatchObject({
        code: ErrorCode.Unauthenticated,
      });
    });
  });

  describe('updateProfile', () => {
    it('returns updated user on success', async () => {
      const f = buildServiceFixture();
      const updatedUser = {
        uid: 'u1',
        email: 'a@b.c',
        name: 'New',
        phone: '+1234567890',
        avatarUrl: null,
      };
      (f.usersService.updateProfile as jest.Mock).mockResolvedValue(updatedUser);
      const svc = await buildAuthService(f);
      const result = await svc.updateProfile('u1', { name: 'New', phone: '+1234567890' });
      expect(result.name).toBe('New');
      expect(result.phone).toBe('+1234567890');
    });

    it('throws Unauthenticated when user is gone', async () => {
      const f = buildServiceFixture();
      const svc = await buildAuthService(f);
      await expect(svc.updateProfile('missing', { name: 'X' })).rejects.toMatchObject({
        code: ErrorCode.Unauthenticated,
      });
    });
  });
});
