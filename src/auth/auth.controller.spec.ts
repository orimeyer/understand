import { Test, TestingModule } from '@nestjs/testing';

import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  let module: TestingModule;
  let controller: AuthController;
  let auth: jest.Mocked<AuthService>;

  beforeEach(async () => {
    auth = {
      loginWithGoogle: jest.fn(),
      refresh: jest.fn(),
      logout: jest.fn(),
      getMe: jest.fn(),
    } as unknown as jest.Mocked<AuthService>;

    module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: auth }],
    }).compile();

    controller = module.get(AuthController);
  });

  afterEach(async () => {
    await module.close();
  });

  it('POST /auth/google delegates to service', async () => {
    auth.loginWithGoogle.mockResolvedValue({
      accessToken: 'a',
      refreshToken: 'r',
      expiresIn: 900,
      user: { id: 'u1', email: 'x@y', name: 'X', avatarUrl: null },
    });
    const result = await controller.google({ idToken: 'id' } as never);
    expect(auth.loginWithGoogle).toHaveBeenCalledWith('id');
    expect(result.accessToken).toBe('a');
  });

  it('POST /auth/refresh delegates to service', async () => {
    auth.refresh.mockResolvedValue({
      accessToken: 'a2',
      refreshToken: 'r2',
      expiresIn: 900,
      user: { id: 'u1', email: null, name: 'X', avatarUrl: null },
    });
    const result = await controller.refresh({ refreshToken: 'rt' } as never);
    expect(auth.refresh).toHaveBeenCalledWith('rt');
    expect(result.accessToken).toBe('a2');
  });

  it('GET /auth/me returns { user } wrapper', async () => {
    auth.getMe.mockResolvedValue({ id: 'u1', email: null, name: 'X', avatarUrl: null });
    const result = await controller.me({ uid: 'u1', email: null });
    expect(result.user.id).toBe('u1');
  });

  it('POST /auth/logout returns void', async () => {
    auth.logout.mockResolvedValue(undefined);
    await expect(controller.logout({ uid: 'u1', email: null })).resolves.toBeUndefined();
    expect(auth.logout).toHaveBeenCalledWith('u1');
  });
});
