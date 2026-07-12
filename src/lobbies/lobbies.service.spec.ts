import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Model } from 'mongoose';

import { ErrorCode } from '../common';

import { Lobby, LobbyDocument } from './entities/lobby.entity';
import { LobbiesService } from './lobbies.service';

describe('LobbiesService', () => {
  let service: LobbiesService;
  let model: jest.Mocked<Model<LobbyDocument>>;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        LobbiesService,
        {
          provide: getModelToken(Lobby.name),
          useValue: {
            create: jest.fn(),
            findById: jest.fn(),
            find: jest.fn(),
          },
        },
      ],
    }).compile();
    service = moduleRef.get(LobbiesService);
    model = moduleRef.get(getModelToken(Lobby.name));
  });

  function mockLobby(overrides: Partial<LobbyDocument> = {}): LobbyDocument {
    return {
      _id: { toString: () => 'lobby-1' },
      hostUid: 'user-1',
      maxPlayers: 4,
      status: 'waiting',
      players: [{ uid: 'user-1', joinedAt: new Date() }],
      createdAt: new Date(),
      save: jest.fn().mockImplementation(function (this: LobbyDocument) {
        return Promise.resolve(this);
      }),
      ...overrides,
    } as unknown as LobbyDocument;
  }

  it('creates a lobby with host as first player', async () => {
    const now = new Date();
    (model.create as jest.Mock).mockResolvedValue({
      _id: { toString: () => 'lobby-1' },
      hostUid: 'user-1',
      maxPlayers: 4,
      status: 'waiting',
      players: [{ uid: 'user-1', joinedAt: now }],
      createdAt: now,
    } as unknown as LobbyDocument);

    const result = await service.create('user-1', 4);

    expect(result.id).toBe('lobby-1');
    expect(result.hostUid).toBe('user-1');
    expect(result.maxPlayers).toBe(4);
    expect(result.status).toBe('waiting');
    expect(result.players).toHaveLength(1);
    expect(result.players[0]!.uid).toBe('user-1');
    expect(model.create).toHaveBeenCalledWith(
      expect.objectContaining({
        hostUid: 'user-1',
        maxPlayers: 4,
        players: expect.arrayContaining([expect.objectContaining({ uid: 'user-1' })]),
      }),
    );
  });

  describe('findAll', () => {
    it('returns only waiting lobbies sorted by newest first', async () => {
      const lobby1 = mockLobby({ _id: { toString: () => 'l1' } } as Partial<LobbyDocument>);
      const lobby2 = mockLobby({ _id: { toString: () => 'l2' } } as Partial<LobbyDocument>);
      const chain = {
        sort: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([lobby1, lobby2]),
      };
      (model.find as jest.Mock).mockReturnValue(chain);

      const result = await service.findAll();
      expect(result).toHaveLength(2);
      expect(result[0]!.id).toBe('l1');
      expect(model.find).toHaveBeenCalledWith({ status: 'waiting' });
      expect(chain.sort).toHaveBeenCalledWith({ createdAt: -1 });
    });
  });

  describe('findById', () => {
    it('returns lobby data when found', async () => {
      const lobby = mockLobby();
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      const result = await service.findById('lobby-1');
      expect(result.id).toBe('lobby-1');
    });

    it('throws LobbyNotFound when missing', async () => {
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      await expect(service.findById('missing')).rejects.toMatchObject({
        code: ErrorCode.LobbyNotFound,
      });
    });
  });

  describe('join', () => {
    it('adds player to lobby', async () => {
      const lobby = mockLobby();
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      const result = await service.join('lobby-1', 'user-2');
      expect(result.players).toHaveLength(2);
      expect(result.players[1]!.uid).toBe('user-2');
      expect(lobby.save).toHaveBeenCalled();
    });

    it('throws LobbyNotFound when missing', async () => {
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      await expect(service.join('missing', 'user-2')).rejects.toMatchObject({
        code: ErrorCode.LobbyNotFound,
      });
    });

    it('throws LobbyAlreadyStarted when status is not waiting', async () => {
      const lobby = mockLobby({ status: 'started' });
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      await expect(service.join('lobby-1', 'user-2')).rejects.toMatchObject({
        code: ErrorCode.LobbyAlreadyStarted,
      });
    });

    it('throws AlreadyInLobby when user already joined', async () => {
      const lobby = mockLobby();
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      await expect(service.join('lobby-1', 'user-1')).rejects.toMatchObject({
        code: ErrorCode.AlreadyInLobby,
      });
    });

    it('throws LobbyFull when at capacity', async () => {
      const lobby = mockLobby({ maxPlayers: 1 });
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      await expect(service.join('lobby-1', 'user-2')).rejects.toMatchObject({
        code: ErrorCode.LobbyFull,
      });
    });
  });

  describe('start', () => {
    it('sets status to started when host calls', async () => {
      const lobby = mockLobby();
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      const result = await service.start('lobby-1', 'user-1');
      expect(result.status).toBe('started');
      expect(lobby.save).toHaveBeenCalled();
    });

    it('throws NotHost when non-host calls', async () => {
      const lobby = mockLobby();
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      await expect(service.start('lobby-1', 'user-2')).rejects.toMatchObject({
        code: ErrorCode.NotHost,
      });
    });

    it('throws LobbyAlreadyStarted when already started', async () => {
      const lobby = mockLobby({ status: 'started' });
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      await expect(service.start('lobby-1', 'user-1')).rejects.toMatchObject({
        code: ErrorCode.LobbyAlreadyStarted,
      });
    });

    it('throws LobbyNotFound when missing', async () => {
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      await expect(service.start('missing', 'user-1')).rejects.toMatchObject({
        code: ErrorCode.LobbyNotFound,
      });
    });
  });

  describe('leave', () => {
    it('removes non-host player from lobby', async () => {
      const lobby = mockLobby({
        players: [
          { uid: 'user-1', joinedAt: new Date() },
          { uid: 'user-2', joinedAt: new Date() },
        ],
      } as Partial<LobbyDocument>);
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      const result = await service.leave('lobby-1', 'user-2');
      expect(result.deleted).toBe(false);
      expect(result.kickedPlayers).toHaveLength(0);
      expect(result.lobby!.players).toHaveLength(1);
      expect(result.lobby!.players[0]!.uid).toBe('user-1');
      expect(lobby.save).toHaveBeenCalled();
    });

    it('deletes lobby and returns kicked players when host leaves', async () => {
      const lobby = mockLobby({
        players: [
          { uid: 'user-1', joinedAt: new Date() },
          { uid: 'user-2', joinedAt: new Date() },
          { uid: 'user-3', joinedAt: new Date() },
        ],
      } as Partial<LobbyDocument>);
      lobby.deleteOne = jest.fn().mockResolvedValue(undefined);
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      const result = await service.leave('lobby-1', 'user-1');
      expect(result.deleted).toBe(true);
      expect(result.lobby).toBeNull();
      expect(result.kickedPlayers).toEqual(['user-2', 'user-3']);
      expect(lobby.deleteOne).toHaveBeenCalled();
    });

    it('throws LobbyNotFound when missing', async () => {
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      await expect(service.leave('missing', 'user-1')).rejects.toMatchObject({
        code: ErrorCode.LobbyNotFound,
      });
    });

    it('throws NotInLobby when user is not a player', async () => {
      const lobby = mockLobby();
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      await expect(service.leave('lobby-1', 'user-99')).rejects.toMatchObject({
        code: ErrorCode.NotInLobby,
      });
    });
  });

  describe('delete', () => {
    it('deletes lobby when host calls', async () => {
      const lobby = mockLobby({
        players: [
          { uid: 'user-1', joinedAt: new Date() },
          { uid: 'user-2', joinedAt: new Date() },
        ],
      } as Partial<LobbyDocument>);
      lobby.deleteOne = jest.fn().mockResolvedValue(undefined);
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      const result = await service.delete('lobby-1', 'user-1');
      expect(result.deleted).toBe(true);
      expect(result.kickedPlayers).toEqual(['user-2']);
      expect(lobby.deleteOne).toHaveBeenCalled();
    });

    it('throws NotHost when non-host calls', async () => {
      const lobby = mockLobby();
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(lobby) });

      await expect(service.delete('lobby-1', 'user-2')).rejects.toMatchObject({
        code: ErrorCode.NotHost,
      });
    });

    it('throws LobbyNotFound when missing', async () => {
      (model.findById as jest.Mock).mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      await expect(service.delete('missing', 'user-1')).rejects.toMatchObject({
        code: ErrorCode.LobbyNotFound,
      });
    });
  });
});
