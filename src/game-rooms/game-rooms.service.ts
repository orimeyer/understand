import { Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { DomainException, ErrorCode } from '../common';

import { GameStateManagerService } from './engine/game-state-manager.service';
import type { GameSnapshot } from './engine/game-state.types';
import { GameFinalResult, GameFinalResultDocument } from './entities/game-result.entity';
import { GameRoom, GameRoomDocument } from './entities/game-room.entity';

@Injectable()
export class GameRoomsService {
  private readonly logger = new Logger(GameRoomsService.name);

  constructor(
    private readonly gameStateManager: GameStateManagerService,
    @InjectModel(GameRoom.name) private readonly gameRooms: Model<GameRoomDocument>,
    @InjectModel(GameFinalResult.name) private readonly gameFinalResults: Model<GameFinalResultDocument>,
  ) {}

  // ── Get Room Metadata ─────────────────────────────────────────────────

  async getRoom(roomId: string, uid: string, webSocketUrl?: string): Promise<{
    roomId: string;
    gameId: string;
    status: string;
    stake: number;
    pot: number;
    playerCount: number;
    maxPlayers: number;
    currentRound: number;
    webSocketUrl: string;
    gameVersion: number;
  }> {
    const room = await this.gameRooms.findOne({ roomId }).exec();
    if (!room) {
      throw new DomainException(ErrorCode.RoomNotFound, 'The requested room does not exist.', 404);
    }

    const playerInRoom = room.players.some((p) => p.uid === uid);
    if (!playerInRoom) {
      throw new DomainException(ErrorCode.PlayerNotInRoom, 'You are not a member of this room.', 403);
    }

    // Prefer in-memory state for live data, fall back to MongoDB
    const state = this.gameStateManager.getState(room.gameId);

    return {
      roomId: room.roomId,
      gameId: room.gameId,
      status: state?.status ?? room.status,
      stake: room.stake,
      pot: room.pot,
      playerCount: room.players.length,
      maxPlayers: room.maxPlayers,
      currentRound: state?.roundNumber ?? room.currentRound,
      webSocketUrl: webSocketUrl
        ?? (process.env.RAILWAY_PUBLIC_DOMAIN
          ? `wss://${process.env.RAILWAY_PUBLIC_DOMAIN}/ws`
          : `ws://${process.env.HOST ?? 'localhost'}:${process.env.PORT ?? '3000'}/ws`),
      gameVersion: state?.version ?? room.version,
    };
  }

  // ── Get Full Snapshot ─────────────────────────────────────────────────

  async getSnapshot(roomId: string, uid: string): Promise<GameSnapshot> {
    const room = await this.gameRooms.findOne({ roomId }).exec();
    if (!room) {
      throw new DomainException(ErrorCode.RoomNotFound, 'The requested room does not exist.', 404);
    }

    const playerInRoom = room.players.some((p) => p.uid === uid);
    if (!playerInRoom) {
      throw new DomainException(ErrorCode.PlayerNotInRoom, 'You are not a member of this room.', 403);
    }

    const snapshot = this.gameStateManager.buildSnapshot(room.gameId, uid);
    if (!snapshot) {
      throw new DomainException(ErrorCode.GameNotStarted, 'Game state not available.', 400);
    }

    return snapshot;
  }

  // ── Leave Room ────────────────────────────────────────────────────────

  async leaveRoom(
    roomId: string,
    uid: string,
    reason: string,
  ): Promise<{ roomId: string; leaveStatus: string }> {
    const room = await this.gameRooms.findOne({ roomId }).exec();
    if (!room) {
      throw new DomainException(ErrorCode.RoomNotFound, 'The requested room does not exist.', 404);
    }

    const playerInRoom = room.players.some((p) => p.uid === uid);
    if (!playerInRoom) {
      throw new DomainException(ErrorCode.PlayerNotInRoom, 'You are not a member of this room.', 403);
    }

    const state = this.gameStateManager.getState(room.gameId);
    if (!state) {
      throw new DomainException(ErrorCode.GameNotStarted, 'Game not found.', 400);
    }

    if (state.status === 'FINISHED') {
      throw new DomainException(ErrorCode.GameAlreadyFinished, 'The game has already finished.', 409);
    }

    const result = this.gameStateManager.handlePlayerLeave(room.gameId, uid);

    return {
      roomId,
      leaveStatus: result.forfeited ? 'LEFT' : 'NOT_LEFT',
    };
  }

  // ── Get Game Result ───────────────────────────────────────────────────

  async getGameResult(gameId: string): Promise<{
    gameId: string;
    roomId: string;
    winnerPlayerId: string;
    finishedAt: string;
    potAwarded: number;
    players: Array<{
      playerId: string;
      displayName: string;
      finalScore: number;
      coinsChange: number;
    }>;
  }> {
    const result = await this.gameFinalResults.findOne({ gameId }).exec();
    if (!result) {
      throw new DomainException(ErrorCode.GameNotStarted, 'Game result not found.', 404);
    }

    return {
      gameId: result.gameId,
      roomId: result.roomId,
      winnerPlayerId: result.winnerPlayerId,
      finishedAt: result.finishedAt.toISOString(),
      potAwarded: result.potAwarded,
      players: result.finalStandings.map((s) => ({
        playerId: s.playerId,
        displayName: s.displayName,
        finalScore: s.score,
        coinsChange: s.coinsChange,
      })),
    };
  }
}
