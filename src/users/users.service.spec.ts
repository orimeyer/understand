import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Model } from 'mongoose';

import { User, UserDocument } from './entities/user.entity';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;
  let model: jest.Mocked<Model<UserDocument>>;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getModelToken(User.name),
          useValue: {
            findOne: jest.fn(),
            create: jest.fn((d) => d as UserDocument),
          },
        },
      ],
    }).compile();
    service = moduleRef.get(UsersService);
    model = moduleRef.get(getModelToken(User.name));
  });

  it('creates a user when none exists', async () => {
    (model.findOne as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });
    (model.create as jest.Mock).mockResolvedValue({
      uid: 'g1',
      email: 'a@b.c',
      name: 'A',
      phone: null,
      avatarUrl: null,
      provider: 'google.com',
    } as unknown as UserDocument);

    const user = await service.findOrCreateFromGoogleProfile({
      sub: 'g1',
      email: 'a@b.c',
      name: 'A',
      picture: null,
    });
    expect(user.uid).toBe('g1');
    expect(model.create).toHaveBeenCalled();
  });

  it('updates profile fields on existing user but never overwrites email with null', async () => {
    const existingUser = {
      uid: 'g1',
      email: 'a@b.c',
      name: 'Old',
      phone: null,
      avatarUrl: null,
      provider: 'google.com',
      save: jest.fn().mockImplementation(function (this: UserDocument) {
        return Promise.resolve(this);
      }),
    };
    (model.findOne as jest.Mock).mockReturnValue({
      exec: jest.fn().mockResolvedValue(existingUser),
    });

    const user = await service.findOrCreateFromGoogleProfile({
      sub: 'g1',
      email: null,
      name: 'New',
      picture: 'pic',
    });
    expect(user.email).toBe('a@b.c');
    expect(user.name).toBe('New');
    expect(user.avatarUrl).toBe('pic');
  });

  it('toPublic projects only safe fields', () => {
    const user = {
      uid: 'g1',
      email: 'a@b.c',
      name: 'A',
      phone: '123',
      avatarUrl: 'pic',
      provider: 'google.com',
    } as unknown as User;
    expect(UsersService.toPublic(user)).toEqual({
      id: 'g1',
      email: 'a@b.c',
      name: 'A',
      phone: '123',
      avatarUrl: 'pic',
    });
  });
});
