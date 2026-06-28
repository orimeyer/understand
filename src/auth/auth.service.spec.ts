import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { Repository } from 'typeorm';

import { DomainException, ErrorCode } from '../common';
import { UsersService } from '../users/users.service';

import { AuthService } from './auth.service';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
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
    create: jest.fn((data: Partial<RefreshTokenEntity>) => ({ ...data }) as RefreshTokenEntity),
    save: jest.fn(async (row: RefreshTokenEntity) => row),
    find: jest.fn(async () => [] as RefreshTokenEntity[]),
    findOne: jest.fn(),
    update: jest.fn(async () => ({ affected: 1 })),
    delete: jest.fn(async () => ({ affected: 0 })),
  } as unknown as jest.Mocked<Repository<RefreshTokenEntity>>;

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
          avatarUrl: p.picture,
          provider: 'google.com' as const,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        // Mirror what the real service would do for `findById`.
        (usersService.findById as jest.Mock).mockResolvedValue(user);
        return user;
      },
    ),
    findById: jest.fn(async () => null),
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
      { provide: getRepositoryToken(RefreshTokenEntity), useValue: fixture.refreshTokens },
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
      expect(f.refreshTokens.save).toHaveBeenCalledTimes(1);
      const savedArg = (f.refreshTokens.save as jest.Mock).mock.calls[0][0] as RefreshTokenEntity;
      expect(savedArg.userId).toBe('google-sub-1');
      expect(savedArg.tokenHash).not.toContain('good-token'); // must be hashed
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
      const rows: RefreshTokenEntity[] = [
        {
          id: 'r1',
          userId: 'u1',
          familyId,
          tokenHash: hash,
          expiresAt: new Date(Date.now() + 60_000),
          revokedAt: null,
          createdAt: new Date(),
          lastUsedAt: null,
        },
      ];
      (f.refreshTokens.find as jest.Mock).mockResolvedValueOnce(rows);

      const svc = await buildAuthService(f);
      const result = await svc.refresh(raw);

      expect(result.refreshToken).not.toBe(raw);
      expect(f.refreshTokens.update).toHaveBeenCalledWith(
        { id: 'r1' },
        expect.objectContaining({ revokedAt: expect.any(Date) }),
      );
      expect(f.refreshTokens.save).toHaveBeenCalledWith(
        expect.objectContaining({ familyId, userId: 'u1' }),
      );
    });

    it('rejects when token is unknown', async () => {
      const f = buildServiceFixture();
      (f.refreshTokens.find as jest.Mock).mockResolvedValueOnce([]);
      const svc = await buildAuthService(f);
      await expect(svc.refresh('never-seen')).rejects.toMatchObject({
        code: ErrorCode.InvalidRefreshToken,
      });
    });

    it('rejects when token is expired', async () => {
      const f = buildServiceFixture();
      const raw = 'old';
      const hash = await argon2.hash(raw);
      (f.refreshTokens.find as jest.Mock).mockResolvedValueOnce([
        {
          id: 'r1',
          userId: 'u1',
          familyId: 'f1',
          tokenHash: hash,
          expiresAt: new Date(Date.now() - 1000),
          revokedAt: null,
          createdAt: new Date(),
          lastUsedAt: null,
        },
      ]);
      const svc = await buildAuthService(f);
      await expect(svc.refresh(raw)).rejects.toMatchObject({
        code: ErrorCode.InvalidRefreshToken,
      });
      expect(f.refreshTokens.update).toHaveBeenCalledWith(
        { id: 'r1' },
        expect.objectContaining({ revokedAt: expect.any(Date) }),
      );
    });

    it('revokes the entire family when a revoked token is reused', async () => {
      const f = buildServiceFixture();
      const raw = 'leaked';
      const hash = await argon2.hash(raw);
      const revokedRow: RefreshTokenEntity = {
        id: 'r1',
        userId: 'u1',
        familyId: 'family-x',
        tokenHash: hash,
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date(Date.now() - 1000),
        createdAt: new Date(),
        lastUsedAt: null,
      };
      // First find returns [] (no active match), second find returns the revoked row.
      (f.refreshTokens.find as jest.Mock)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([revokedRow]);

      const svc = await buildAuthService(f);
      await expect(svc.refresh(raw)).rejects.toMatchObject({
        code: ErrorCode.InvalidRefreshToken,
      });
      // Family revocation issued.
      expect(f.refreshTokens.update).toHaveBeenCalledWith(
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
      expect(f.refreshTokens.update).toHaveBeenCalledWith(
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
});
