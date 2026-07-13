import { CanActivate, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { WebSocket } from 'ws';

import { type AppConfig } from '../../config/configuration';

export interface WsAuthenticatedUser {
  uid: string;
  email: string | null;
}

interface JwtPayload {
  sub: string;
  email: string | null;
  iat: number;
  exp: number;
  jti: string;
}

/**
 * WebSocket authentication guard. Extracts and verifies the JWT from
 * the query parameter `accessToken` on the initial WebSocket connection.
 * Attaches the authenticated user to `socket.data.user`.
 */
@Injectable()
export class WsAuthGuard implements CanActivate {
  private readonly logger = new Logger(WsAuthGuard.name);

  constructor(
    private readonly config: ConfigService<AppConfig>,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const client = context.switchToWs().getClient<WebSocket & { data: { user?: WsAuthenticatedUser } }>();

    try {
      const url = new URL(client.url, 'http://localhost');
      const token = url.searchParams.get('accessToken');

      if (!token) {
        this.logger.warn('WebSocket connection without accessToken');
        client.close(4001, 'Missing access token');
        return false;
      }

      const secret = this.config.get('jwt.accessSecret', { infer: true }) as string;
      const payload = this.jwt.verify<JwtPayload>(token, { secret });

      if (!payload?.sub) {
        client.close(4001, 'Invalid token payload');
        return false;
      }

      client.data = client.data || {};
      client.data.user = { uid: payload.sub, email: payload.email ?? null };
      return true;
    } catch {
      this.logger.warn('WebSocket JWT verification failed');
      client.close(4001, 'Invalid or expired token');
      return false;
    }
  }
}
