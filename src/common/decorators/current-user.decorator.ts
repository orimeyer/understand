import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface AuthenticatedUser {
  uid: string;
  email: string | null;
}

/**
 * Extracts the authenticated user attached by `JwtAuthGuard` → `JwtStrategy`.
 * Usage: `@CurrentUser() user: AuthenticatedUser`.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    if (!req.user) {
      throw new Error(
        '@CurrentUser used on a route without JwtAuthGuard or marked @Public() — programmer error.',
      );
    }
    return req.user;
  },
);
