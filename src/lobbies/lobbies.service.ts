import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { DomainException, ErrorCode } from '../common';
import { GameStateManagerService } from '../game-rooms/engine/game-state-manager.service';
import { UsersService } from '../users/users.service';

import { Lobby, LobbyDocument } from './entities/lobby.entity';

export interface LobbyData {
  id: string;
  hostUid: string;
  maxPlayers: number;
  status: string;
  players: { uid: string; joinedAt: string }[];
  createdAt: string;
}

@Injectable()
export class LobbiesService implements OnModuleInit {
  private readonly logger = new Logger(LobbiesService.name);

  constructor(
    @InjectModel(Lobby.name) private readonly lobbies: Model<LobbyDocument>,
    private readonly gameStateManager: GameStateManagerService,
    private readonly users: UsersService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.cleanupStaleLobbies();
  }

  async findAll(): Promise<LobbyData[]> {
    const lobbies = await this.lobbies.find({ status: 'waiting' }).sort({ createdAt: -1 }).exec();
    return lobbies.map((l) => LobbiesService.toLobbyData(l));
  }

  async create(hostUid: string, maxPlayers: number): Promise<LobbyData> {
    const lobby = await this.lobbies.create({
      hostUid,
      maxPlayers,
      players: [{ uid: hostUid, joinedAt: new Date() }],
    });
    return LobbiesService.toLobbyData(lobby);
  }

  async findById(lobbyId: string): Promise<LobbyData> {
    const lobby = await this.lobbies.findById(lobbyId).exec();
    if (!lobby) {
      throw new DomainException(ErrorCode.LobbyNotFound, 'Lobby not found', 404);
    }
    return LobbiesService.toLobbyData(lobby);
  }

  async join(lobbyId: string, uid: string): Promise<LobbyData> {
    const lobby = await this.lobbies.findById(lobbyId).exec();
    if (!lobby) {
      throw new DomainException(ErrorCode.LobbyNotFound, 'Lobby not found', 404);
    }
    if (lobby.status !== 'waiting') {
      throw new DomainException(ErrorCode.LobbyAlreadyStarted, 'Lobby has already started', 409);
    }
    if (lobby.players.some((p) => p.uid === uid)) {
      throw new DomainException(ErrorCode.AlreadyInLobby, 'Already in this lobby', 409);
    }
    if (lobby.players.length >= lobby.maxPlayers) {
      throw new DomainException(ErrorCode.LobbyFull, 'Lobby is full', 409);
    }

    lobby.players.push({ uid, joinedAt: new Date() });
    await lobby.save();
    return LobbiesService.toLobbyData(lobby);
  }

  async start(lobbyId: string, uid: string): Promise<LobbyData> {
    const lobby = await this.lobbies.findById(lobbyId).exec();
    if (!lobby) {
      throw new DomainException(ErrorCode.LobbyNotFound, 'Lobby not found', 404);
    }
    if (lobby.hostUid !== uid) {
      throw new DomainException(ErrorCode.NotHost, 'Only the host can start the game', 403);
    }
    if (lobby.status !== 'waiting') {
      throw new DomainException(ErrorCode.LobbyAlreadyStarted, 'Lobby has already started', 409);
    }

    // Create the game room FIRST, then flip the lobby status.
    // This way if createGame fails, the lobby stays 'waiting' and
    // the frontend won't navigate to a non-existent room.
    const roomId = lobby._id!.toString();
    const playersWithInfo = await Promise.all(
      lobby.players.map(async (p, i) => {
        const user = await this.users.findById(p.uid);
        return {
          uid: p.uid,
          displayName: user?.name ?? 'Player',
          avatarUrl: user?.avatarUrl ?? null,
          seat: i,
        };
      }),
    );
    await this.gameStateManager.createGame(roomId, playersWithInfo);

    lobby.status = 'started';
    await lobby.save();

    return LobbiesService.toLobbyData(lobby);
  }

  async leave(lobbyId: string, uid: string): Promise<{ lobby: LobbyData | null; deleted: boolean; kickedPlayers: string[] }> {
    const lobby = await this.lobbies.findById(lobbyId).exec();
    if (!lobby) {
      throw new DomainException(ErrorCode.LobbyNotFound, 'Lobby not found', 404);
    }
    if (!lobby.players.some((p) => p.uid === uid)) {
      throw new DomainException(ErrorCode.NotInLobby, 'You are not in this lobby', 409);
    }

    if (lobby.hostUid === uid) {
      const kickedPlayers = lobby.players.filter((p) => p.uid !== uid).map((p) => p.uid);
      await lobby.deleteOne();
      return { lobby: null, deleted: true, kickedPlayers };
    }

    lobby.players = lobby.players.filter((p) => p.uid !== uid);
    await lobby.save();
    return { lobby: LobbiesService.toLobbyData(lobby), deleted: false, kickedPlayers: [] };
  }

  async delete(lobbyId: string, uid: string): Promise<{ deleted: boolean; kickedPlayers: string[] }> {
    const lobby = await this.lobbies.findById(lobbyId).exec();
    if (!lobby) {
      throw new DomainException(ErrorCode.LobbyNotFound, 'Lobby not found', 404);
    }
    if (lobby.hostUid !== uid) {
      throw new DomainException(ErrorCode.NotHost, 'Only the host can delete the lobby', 403);
    }

    const kickedPlayers = lobby.players.filter((p) => p.uid !== uid).map((p) => p.uid);
    await lobby.deleteOne();
    return { deleted: true, kickedPlayers };
  }

  static toLobbyData(lobby: Lobby | LobbyDocument): LobbyData {
    const doc = lobby as LobbyDocument;
    return {
      id: doc._id?.toString() ?? '',
      hostUid: lobby.hostUid,
      maxPlayers: lobby.maxPlayers,
      status: lobby.status,
      players: lobby.players.map((p) => ({
        uid: p.uid,
        joinedAt: p.joinedAt instanceof Date ? p.joinedAt.toISOString() : String(p.joinedAt),
      })),
      createdAt: (doc as any).createdAt instanceof Date
        ? ((doc as any).createdAt as Date).toISOString()
        : new Date().toISOString(),
    };
  }

  /** Delete waiting lobbies older than 5 minutes (orphan cleanup). */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async cleanupStaleLobbies(): Promise<void> {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const result = await this.lobbies
      .deleteMany({ status: 'waiting', createdAt: { $lt: fiveMinutesAgo } })
      .exec();
    if (result.deletedCount > 0) {
      this.logger.log(`Cleaned up ${result.deletedCount} stale lobby(ies).`);
    }
  }
}
