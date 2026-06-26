import { SetMetadata } from '@nestjs/common';

/**
 * Marks a route or controller as publicly accessible, bypassing the global
 * `JwtAuthGuard`. Use sparingly — every unauthenticated endpoint is a
 * potential abuse vector.
 */
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
