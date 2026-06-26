import * as http from 'node:http';

import type { INestApplication } from '@nestjs/common';

import { buildTestApp, type BuiltApp } from './helpers/test-app';

interface TestHandle {
  server: http.Server;
  app: INestApplication;
  verifier: BuiltApp['verifier'];
  close: () => Promise<void>;
}

async function start(built: BuiltApp): Promise<TestHandle> {
  const server = await built.app.listen(0);
  return {
    server,
    app: built.app,
    verifier: built.verifier,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err: Error | undefined) => (err ? reject(err) : resolve())),
      );
      await built.cleanup();
    },
  };
}

async function request(
  handle: TestHandle,
  method: string,
  path: string,
  opts: { body?: unknown; token?: string } = {},
): Promise<{ status: number; body: unknown }> {
  const addr = handle.server.address();
  if (!addr || typeof addr === 'string') throw new Error('bad server addr');
  const { port } = addr;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.token) headers['authorization'] = `Bearer ${opts.token}`;

  const bodyJson = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: bodyJson
          ? { ...headers, 'content-length': Buffer.byteLength(bodyJson).toString() }
          : headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let body: unknown = text;
          try {
            body = text ? JSON.parse(text) : null;
          } catch {
            /* keep text */
          }
          resolve({ status: res.statusCode ?? 0, body });
        });
      },
    );
    req.on('error', reject);
    if (bodyJson) req.write(bodyJson);
    req.end();
  });
}

const OK_GOOGLE = {
  sub: 'google-sub-e2e-1',
  email: 'eve@example.com',
  email_verified: true,
  name: 'Eve',
  picture: null,
};

describe('Auth (e2e)', () => {
  let h: TestHandle;

  beforeAll(async () => {
    const built = await buildTestApp();
    h = await start(built);
  });

  afterAll(async () => {
    await h.close();
  });

  it('GET /health returns ok', async () => {
    const r = await request(h, 'GET', '/v1/health');
    expect(r.status).toBe(200);
    expect((r.body as { status: string }).status).toBe('ok');
  });

  it('GET /ready returns ok when DB is reachable', async () => {
    const r = await request(h, 'GET', '/v1/ready');
    expect(r.status).toBe(200);
  });

  it('POST /v1/auth/google issues tokens on happy path', async () => {
    h.verifier.verify.mockResolvedValue(OK_GOOGLE);
    const r = await request(h, 'POST', '/v1/auth/google', {
      body: { idToken: 'good-google-id-token' },
    });
    expect(r.status).toBe(200);
    const body = r.body as {
      accessToken: string;
      refreshToken: string;
      expiresIn: number;
      user: { id: string; email: string | null };
    };
    expect(body.accessToken).toMatch(/\./);
    expect(body.refreshToken).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(body.user.id).toBe('google-sub-e2e-1');
  });

  it('POST /v1/auth/google returns 400 envelope on missing idToken', async () => {
    const r = await request(h, 'POST', '/v1/auth/google', { body: {} });
    expect(r.status).toBe(400);
    expect(r.body).toEqual({
      error: {
        code: 'invalid_request',
        message: 'Validation failed',
        details: { errors: expect.any(Array) },
      },
    });
  });

  it('POST /v1/auth/google returns 401 envelope on bad Google token', async () => {
    h.verifier.verify.mockRejectedValue(new Error('bad audience'));
    const r = await request(h, 'POST', '/v1/auth/google', {
      body: { idToken: 'bad-google-id-token' },
    });
    expect(r.status).toBe(401);
    expect(r.body).toEqual({
      error: {
        code: 'invalid_google_token',
        message: 'Google rejected the ID token',
        details: null,
      },
    });
  });

  it('GET /v1/auth/me requires bearer token', async () => {
    const r = await request(h, 'GET', '/v1/auth/me');
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({
      error: { code: 'unauthenticated' },
    });
  });

  it('full round-trip: login → me → refresh → logout', async () => {
    h.verifier.verify.mockResolvedValue({
      sub: 'google-sub-roundtrip',
      email: 'rt@example.com',
      email_verified: true,
      name: 'Roundtrip',
      picture: null,
    });
    const login = await request(h, 'POST', '/v1/auth/google', {
      body: { idToken: 'roundtrip-google-id-token' },
    });
    expect(login.status).toBe(200);
    const { accessToken, refreshToken } = login.body as {
      accessToken: string;
      refreshToken: string;
    };

    const me = await request(h, 'GET', '/v1/auth/me', { token: accessToken });
    expect(me.status).toBe(200);
    expect((me.body as { user: { id: string } }).user.id).toBe('google-sub-roundtrip');

    const refreshed = await request(h, 'POST', '/v1/auth/refresh', { body: { refreshToken } });
    expect(refreshed.status).toBe(200);
    const { accessToken: newAccess, refreshToken: newRefresh } = refreshed.body as {
      accessToken: string;
      refreshToken: string;
    };
    expect(newAccess).not.toBe(accessToken);
    expect(newRefresh).not.toBe(refreshToken);

    // Old refresh token must be revoked — using it triggers reuse detection
    // and family kill. We don't care about the specific error, only that
    // the new one still works.
    const stale = await request(h, 'POST', '/v1/auth/refresh', { body: { refreshToken } });
    expect(stale.status).toBe(401);

    const logout = await request(h, 'POST', '/v1/auth/logout', { token: newAccess });
    expect(logout.status).toBe(204);

    const newAfterLogout = await request(h, 'POST', '/v1/auth/refresh', {
      body: { refreshToken: newRefresh },
    });
    expect(newAfterLogout.status).toBe(401);
  });
});
