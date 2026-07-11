import { OAuth2Client } from 'google-auth-library';

/**
 * Injection token for the Google ID-token verifier. Production binds
 * `GoogleIdTokenVerifier` (the default implementation); tests bind a stub
 * that mints verifiable tokens locally.
 */
export const GOOGLE_VERIFIER = Symbol('GOOGLE_VERIFIER');

export interface GoogleIdTokenVerifier {
  verify(idToken: string): Promise<{
    sub: string;
    email: string | null;
    email_verified: boolean | undefined;
    name: string | null;
    picture: string | null;
  }>;
}

/**
 * Production implementation. Caches the OAuth2Client and pins the audience
 * to the configured client IDs. Multiple client IDs are supported by passing
 * an array to `verifyIdToken`.
 */
export class GoogleOAuth2Verifier implements GoogleIdTokenVerifier {
  private readonly client: OAuth2Client;
  private readonly clientIds: string[];

  constructor(clientIds: string[]) {
    this.clientIds = clientIds;
    this.client = new OAuth2Client(clientIds.length ? clientIds[0] : undefined);
  }

  async verify(idToken: string) {
    const payload = (
      await this.client.verifyIdToken({
        idToken,
        audience: this.clientIds,
      })
    ).getPayload();
    if (!payload?.sub) {
      throw new Error('Empty Google token payload');
    }
    return {
      sub: payload.sub,
      email: payload.email ?? null,
      email_verified: payload.email_verified,
      name: payload.name ?? null,
      picture: payload.picture ?? null,
    };
  }
}
