import { randomBytes, timingSafeEqual } from 'node:crypto';

import * as argon2 from 'argon2';

/**
 * Generates a cryptographically random opaque token, base64url-encoded.
 * 32 bytes ≈ 256 bits of entropy — well beyond brute-force feasibility.
 */
export function generateOpaqueToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

/**
 * Hashes an opaque token using argon2id with sensible defaults. The resulting
 * hash is what we persist; the raw token is never written to disk.
 */
export function hashToken(token: string): Promise<string> {
  return argon2.hash(token, {
    type: argon2.argon2id,
    memoryCost: 19456, // ~19 MiB — OWASP minimum
    timeCost: 2,
    parallelism: 1,
  });
}

/**
 * Constant-time comparison helper. Used when we want to avoid a full argon2
 * verify on short-circuit comparison paths.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}
