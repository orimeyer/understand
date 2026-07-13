import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';

import { GameFinalResult, RoundResult } from '../entities/game-result.entity';
import { GameRoom } from '../entities/game-room.entity';

import { GameStateManagerService } from './game-state-manager.service';
import { GamePhase, GameStatus, ConnectionStatus } from './game-state.types';

const mockModel = () => ({
  create: jest.fn(),
  findOne: jest.fn(),
  find: jest.fn(),
  updateOne: jest.fn(),
});

describe('GameStateManagerService', () => {
  let service: GameStateManagerService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GameStateManagerService,
        { provide: getModelToken(GameRoom.name), useFactory: mockModel },
        { provide: getModelToken(RoundResult.name), useFactory: mockModel },
        { provide: getModelToken(GameFinalResult.name), useFactory: mockModel },
      ],
    }).compile();

    service = module.get<GameStateManagerService>(GameStateManagerService);
  });

  describe('createGame', () => {
    it('should create a game with correct initial state', async () => {
      const players = [
        { uid: 'p1', displayName: 'Alice', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'Bob', avatarUrl: null, seat: 1 },
      ];

      const state = await service.createGame('room-1', players);

      expect(state.gameId).toBeDefined();
      expect(state.roomId).toBe('room-1');
      expect(state.version).toBe(1);
      expect(state.status).toBe(GameStatus.IN_PROGRESS);
      expect(state.phase).toBe(GamePhase.WAITING_FOR_DISCARD);
      expect(state.roundNumber).toBe(1);
      expect(state.players).toHaveLength(2);
      expect(state.players[0]!.hand).toHaveLength(5);
      expect(state.players[1]!.hand).toHaveLength(5);
      expect(state.players[0]!.isHost).toBe(true);
      expect(state.players[1]!.isHost).toBe(false);
    });

    it('should deal unique cards', async () => {
      const players = [
        { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1 },
        { uid: 'p3', displayName: 'C', avatarUrl: null, seat: 2 },
      ];

      const state = await service.createGame('room-2', players);

      const allCardIds = state.players.flatMap((p) => p.hand.map((c) => c.cardId));
      expect(new Set(allCardIds).size).toBe(allCardIds.length);
    });
  });

  describe('buildSnapshot', () => {
    it('should return null for non-existent game', () => {
      expect(service.buildSnapshot('nonexistent', 'p1')).toBeNull();
    });

    it('should include only cardCount for opponents', async () => {
      const players = [
        { uid: 'p1', displayName: 'Alice', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'Bob', avatarUrl: null, seat: 1 },
      ];

      const state = await service.createGame('room-1', players);
      const snapshot = service.buildSnapshot(state.gameId, 'p1');

      expect(snapshot).not.toBeNull();
      expect(snapshot!.self.hand.length).toBe(5);
      expect(snapshot!.self.handValue).toBeGreaterThanOrEqual(0);

      const opponent = snapshot!.players.find((p) => p.playerId === 'p2');
      expect(opponent?.cardCount).toBe(5);
    });

    it('should include allowedActions for the requesting player', async () => {
      const players = [
        { uid: 'p1', displayName: 'Alice', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'Bob', avatarUrl: null, seat: 1 },
      ];

      const state = await service.createGame('room-1', players);
      const snapshot = service.buildSnapshot(state.gameId, 'p1');

      expect(snapshot!.allowedActions).toContain('DISCARD');
    });

    it('should not include hand data for opponents in snapshot', async () => {
      const players = [
        { uid: 'p1', displayName: 'Alice', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'Bob', avatarUrl: null, seat: 1 },
      ];

      const state = await service.createGame('room-1', players);
      const snapshot = service.buildSnapshot(state.gameId, 'p1');

      // Opponent should not have hand data in snapshot
      const opponent = snapshot!.players.find((p) => p.playerId === 'p2');
      expect(opponent).toBeDefined();
      expect((opponent as any).hand).toBeUndefined();
      expect(opponent?.cardCount).toBe(5);
    });
  });

  describe('checkVersion', () => {
    it('should return ok when versions match', async () => {
      const state = await service.createGame('room-1', [
        { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1 },
      ]);

      const result = service.checkVersion(state, 1);
      expect(result.ok).toBe(true);
    });

    it('should return not ok when versions mismatch', async () => {
      const state = await service.createGame('room-1', [
        { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1 },
      ]);

      const result = service.checkVersion(state, 99);
      expect(result.ok).toBe(false);
      expect(result.currentVersion).toBe(1);
    });
  });

  describe('idempotency', () => {
    it('should detect duplicate requestIds', async () => {
      const state = await service.createGame('room-1', [
        { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1 },
      ]);

      service.recordRequestId(state, 'p1', 'req-1');
      expect(service.checkIdempotency(state, 'p1', 'req-1').isDuplicate).toBe(true);
      expect(service.checkIdempotency(state, 'p1', 'req-2').isDuplicate).toBe(false);
    });
  });

  describe('applyDiscard', () => {
    it('should reject when not current player turn', async () => {
      const state = await service.createGame('room-1', [
        { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1 },
      ]);

      const result = service.applyDiscard(state, 'p2', [state.players[1]!.hand[0]!.cardId]);
      expect(result.accepted).toBe(false);
    });

    it('should accept valid single card discard', async () => {
      const state = await service.createGame('room-1', [
        { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1 },
      ]);

      const cardId = state.players[0]!.hand[0]!.cardId;
      const result = service.applyDiscard(state, 'p1', [cardId]);
      expect(result.accepted).toBe(true);
      expect(state.players[0]!.hand).toHaveLength(4);
      expect(state.version).toBe(2);
      expect(state.phase).toBe(GamePhase.WAITING_FOR_DRAW);
    });
  });

  describe('applyDraw', () => {
    it('should draw from deck and advance turn', async () => {
      const state = await service.createGame('room-1', [
        { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1 },
      ]);

      // Put a card on deck for drawing
      const { YanivEngine } = await import('./yaniv-engine');
      state.table.deck.push(YanivEngine.createDeck(false)[0]!);
      state.phase = GamePhase.WAITING_FOR_DRAW;

      const result = service.applyDraw(state, 'p1', 'DECK');
      expect(result.accepted).toBe(true);
      expect(state.players[0]!.hand).toHaveLength(6);
      expect(state.currentPlayerIndex).toBe(1);
      expect(state.phase).toBe(GamePhase.WAITING_FOR_DISCARD);
    });
  });

  describe('handleDisconnect / handleReconnect', () => {
    it('should update connection status', async () => {
      const state = await service.createGame('room-1', [
        { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0 },
        { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1 },
      ]);

      service.handleDisconnect(state.gameId, 'p1');
      expect(state.players[0]!.connectionStatus).toBe(ConnectionStatus.RECONNECTING);
      expect(state.players[0]!.isConnected).toBe(false);

      service.handleReconnect(state.gameId, 'p1');
      expect(state.players[0]!.connectionStatus).toBe(ConnectionStatus.CONNECTED);
      expect(state.players[0]!.isConnected).toBe(true);
    });
  });
});
