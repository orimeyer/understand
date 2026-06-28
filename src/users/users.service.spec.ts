import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { UserEntity } from './entities/user.entity';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;
  let repo: jest.Mocked<Repository<UserEntity>>;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(UserEntity),
          useValue: {
            findOne: jest.fn(),
            create: jest.fn((d) => d as UserEntity),
            save: jest.fn(async (u: UserEntity) => u),
          },
        },
      ],
    }).compile();
    service = moduleRef.get(UsersService);
    repo = moduleRef.get(getRepositoryToken(UserEntity));
  });

  it('creates a user when none exists', async () => {
    (repo.findOne as jest.Mock).mockResolvedValue(null);
    const user = await service.findOrCreateFromGoogleProfile({
      sub: 'g1',
      email: 'a@b.c',
      name: 'A',
      picture: null,
    });
    expect(user.uid).toBe('g1');
    expect(repo.save).toHaveBeenCalled();
  });

  it('updates profile fields on existing user but never overwrites email with null', async () => {
    (repo.findOne as jest.Mock).mockResolvedValue({
      uid: 'g1',
      email: 'a@b.c',
      name: 'Old',
      avatarUrl: null,
      provider: 'google.com',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const user = await service.findOrCreateFromGoogleProfile({
      sub: 'g1',
      email: null, // simulated: user revoked email permission
      name: 'New',
      picture: 'pic',
    });
    expect(user.email).toBe('a@b.c'); // preserved
    expect(user.name).toBe('New');
    expect(user.avatarUrl).toBe('pic');
  });

  it('toPublic projects only safe fields', () => {
    const user: UserEntity = {
      uid: 'g1',
      email: 'a@b.c',
      name: 'A',
      avatarUrl: 'pic',
      provider: 'google.com',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as UserEntity;
    expect(UsersService.toPublic(user)).toEqual({
      id: 'g1',
      email: 'a@b.c',
      name: 'A',
      avatarUrl: 'pic',
    });
  });
});
