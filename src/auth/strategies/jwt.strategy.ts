import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

import { type AuthenticatedUser } from '../../common';
import type { AppConfig } from '../../config/configuration';

interface JwtPayload {
  sub: string;
  email: string | null;
  iat: number;
  exp: number;
  jti: string;
}

/**
 * Stateless JWT verification. We don't load the user from DB on every request —
 * the access token is short-lived (15 min) so a stale record is acceptable.
 * Revocation is enforced via the refresh-token chain (which we always check
 * on /auth/refresh and /auth/logout).
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(config: ConfigService<AppConfig>) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get('jwt.accessSecret', { infer: true }) as string,
    });
  }

  validate(payload: JwtPayload): AuthenticatedUser {
    if (!payload?.sub) {
      throw new UnauthorizedException({
        code: 'unauthenticated',
        message: 'Malformed token payload',
      });
    }
    return { uid: payload.sub, email: payload.email ?? null };
  }
}
