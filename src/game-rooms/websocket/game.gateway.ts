import { randomUUID } from 'node:crypto';

import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, WebSocket } from 'ws';

import { type AppConfig } from '../../config/configuration';
import { GameStateManagerService } from '../engine/game-state-manager.service';
import { YanivEngine } from '../engine/yaniv-engine';

import { ConnectionManagerService, type PlayerConnection } from './connection-manager.service';
import { type WsAuthenticatedUser } from './ws-auth.guard';
import type {
  GameCommandAcceptedPayload,
  GameCommandRejectedPayload,
  GameRoundEndedPayload,
  GameSnapshot,
  GameStateUpdatedPayload,
  GameTurnStartedPayload,
  QuickChatPayload,
  RoomSubscribedPayload,
  WsEnvelope,
} from './ws.types';

interface JwtPayload {
  sub: string;
  email: string | null;
  iat: number;
  exp: number;
  jti: string;
}

@WebSocketGateway({ path: '/ws', cors: { origin: '*' } })
export class GameGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(GameGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly gameStateManager: GameStateManagerService,
    private readonly connectionManager: ConnectionManagerService,
    private readonly config: ConfigService<AppConfig>,
    private readonly jwt: JwtService,
  ) {}

  // ── Connection Lifecycle ──────────────────────────────────────────────

  handleConnection(socket: WebSocket): void {
    // Manually verify JWT from query parameter (NestJS @UseGuards doesn't work with ws library)
    // In NestJS ws adapter, the upgrade request is on (socket)._req or (socket).req
    const req = (socket as any)._req ?? (socket as any).req;
    const requestUrl = req?.url ?? socket.url;
    this.logger.debug(`Socket connected: ${requestUrl ?? 'unknown'}`);

    if (!requestUrl) {
      this.logger.warn('Socket has no URL — cannot authenticate');
      socket.close(4001, 'Cannot authenticate');
      return;
    }

    try {
      const url = new URL(requestUrl, 'http://localhost');
      const token = url.searchParams.get('accessToken');

      if (!token) {
        this.logger.warn('WebSocket connection without accessToken');
        socket.close(4001, 'Missing access token');
        return;
      }

      const secret = this.config.get('jwt.accessSecret', { infer: true }) as string;
      const payload = this.jwt.verify<JwtPayload>(token, { secret });

      if (!payload?.sub) {
        socket.close(4001, 'Invalid token payload');
        return;
      }

      (socket as any).data = (socket as any).data || {};
      (socket as any).data.user = { uid: payload.sub, email: payload.email ?? null } as WsAuthenticatedUser;
      this.logger.debug(`WebSocket authenticated: ${payload.sub}`);
    } catch {
      this.logger.warn('WebSocket JWT verification failed');
      socket.close(4001, 'Invalid or expired token');
      return;
    }

    this.handleMessages(socket);
  }

  handleDisconnect(socket: WebSocket): void {
    const socketId = (socket as any)['id'] as string | undefined;
    if (!socketId) return;

    const conn = this.connectionManager.getConnection(socketId);
    if (conn) {
      this.gameStateManager.handleDisconnect(conn.gameId, conn.uid);

      // Broadcast connection changed
      const event = this.makeEnvelope(
        'game.player.connection_changed',
        conn.roomId,
        conn.gameId,
        undefined,
        {
          playerId: conn.uid,
          connectionStatus: 'RECONNECTING',
          reconnectDeadline: new Date(Date.now() + 60_000).toISOString(),
        },
      );
      this.connectionManager.broadcastToRoom(conn.roomId, event);
    }

    this.connectionManager.removeConnection(socketId);
  }

  // ── Message Router ────────────────────────────────────────────────────

  handleMessages(socket: WebSocket): void {
    socket.on('message', (raw: Buffer | string) => {
      try {
        const msg = JSON.parse(String(raw)) as WsEnvelope;
        this.routeMessage(socket, msg).catch((err) => {
          this.logger.error(`Error handling ${msg.type}: ${(err as Error).message}`);
        });
      } catch {
        this.logger.warn('Invalid JSON received');
      }
    });
  }

  private async routeMessage(socket: WebSocket, msg: WsEnvelope): Promise<void> {
    switch (msg.type) {
      case 'connection.authenticate':
        return this.handleAuthenticate(socket, msg);
      case 'room.subscribe':
        return this.handleSubscribe(socket, msg);
      case 'room.unsubscribe':
        return this.handleUnsubscribe(socket, msg);
      case 'game.command.discard':
        return this.handleDiscard(socket, msg);
      case 'game.command.draw':
        return this.handleDraw(socket, msg);
      case 'game.command.declare_yaniv':
        return this.handleDeclareYaniv(socket, msg);
      case 'game.command.request_snapshot':
        return this.handleRequestSnapshot(socket, msg);
      case 'game.command.quick_chat':
        return this.handleQuickChat(socket, msg);
      case 'connection.ping':
        return this.handlePing(socket, msg);
      default:
        this.logger.warn(`Unknown message type: ${msg.type}`);
    }
  }

  // ── Authenticate ──────────────────────────────────────────────────────

  private handleAuthenticate(socket: WebSocket, msg: WsEnvelope): void {
    const user = (socket as any).data?.user as WsAuthenticatedUser | undefined;
    if (!user) {
      this.sendToSocket(socket, this.makeEnvelope('connection.authenticated', undefined, undefined, msg.requestId, { error: 'Not authenticated' }));
      return;
    }

    const connectionId = `conn-${randomUUID()}`;

    // Store the user info on the socket for later
    (socket as any).__yanivUser = user;
    (socket as any).__connectionId = connectionId;

    this.sendToSocket(socket, this.makeEnvelope('connection.authenticated', undefined, undefined, msg.requestId, {
      playerId: user.uid,
      connectionId,
    }));
  }

  // ── Subscribe ─────────────────────────────────────────────────────────

  private handleSubscribe(socket: WebSocket, msg: WsEnvelope): void {
    const user = (socket as any).__yanivUser as WsAuthenticatedUser | undefined;
    const connectionId = (socket as any).__connectionId as string | undefined;
    if (!user || !connectionId) {
      this.sendError(socket, msg.requestId ?? '', 'UNAUTHORIZED', 'Not authenticated');
      return;
    }

    const roomId = msg.roomId;
    if (!roomId) {
      this.sendError(socket, msg.requestId ?? '', 'ROOM_NOT_FOUND', 'roomId required');
      return;
    }

    const gameId = this.gameStateManager.getGameIdByRoomId(roomId);
    if (!gameId) {
      this.sendError(socket, msg.requestId ?? '', 'ROOM_NOT_FOUND', 'Game not found for this room');
      return;
    }

    const state = this.gameStateManager.getState(gameId);
    if (!state) {
      this.sendError(socket, msg.requestId ?? '', 'GAME_NOT_STARTED', 'Game not found');
      return;
    }

    // Validate player is in the game
    const playerInGame = state.players.some((p) => p.uid === user.uid);
    if (!playerInGame) {
      this.sendError(socket, msg.requestId ?? '', 'PLAYER_NOT_IN_ROOM', 'You are not in this room');
      return;
    }

    // Register connection
    const socketId = (socket as any)['id'] as string | undefined ?? randomUUID();
    (socket as any)['id'] = socketId;

    this.connectionManager.addConnection(socket, socketId, user.uid, roomId, gameId, connectionId);
    this.connectionManager.broadcastToRoom(roomId, this.makeEnvelope('game.player.connection_changed', roomId, gameId, undefined, {
      playerId: user.uid,
      connectionStatus: 'CONNECTED',
      reconnectDeadline: null,
    }), user.uid);

    // Check version
    const payload = (msg.payload ?? {}) as { lastKnownVersion?: number };
    const lastKnownVersion = payload.lastKnownVersion ?? 0;
    const snapshotRequired = lastKnownVersion !== state.version;

    const subscribedPayload: RoomSubscribedPayload = {
      gameId,
      currentVersion: state.version,
      snapshotRequired,
    };

    this.sendToSocket(socket, this.makeEnvelope('room.subscribed', roomId, gameId, msg.requestId, subscribedPayload));

    // Send snapshot if needed
    if (snapshotRequired) {
      const snapshot = this.gameStateManager.buildSnapshot(gameId, user.uid);
      if (snapshot) {
        this.sendToSocket(socket, this.makeEnvelope('game.snapshot', roomId, gameId, undefined, snapshot));
      }
    }
  }

  // ── Unsubscribe ───────────────────────────────────────────────────────

  private handleUnsubscribe(socket: WebSocket, msg: WsEnvelope): void {
    const socketId = (socket as any)['id'] as string | undefined;
    if (!socketId) return;

    const conn = this.connectionManager.getConnection(socketId);
    if (conn) {
      this.gameStateManager.handleDisconnect(conn.gameId, conn.uid);
      this.connectionManager.removeConnection(socketId);
    }

    this.sendToSocket(socket, this.makeEnvelope('room.unsubscribed', msg.roomId, undefined, msg.requestId, {}));
  }

  // ── Discard ───────────────────────────────────────────────────────────

  private handleDiscard(socket: WebSocket, msg: WsEnvelope): void {
    const conn = this.getValidatedConnection(socket);
    if (!conn) return;

    const state = this.gameStateManager.getState(conn.gameId);
    if (!state) {
      this.rejectCommand(conn, msg, 'GAME_NOT_STARTED', 'Game not found');
      return;
    }

    // Version check
    const versionPayload = (msg.payload ?? {}) as { expectedVersion?: number };
    const versionCheck = this.gameStateManager.checkVersion(state, versionPayload.expectedVersion ?? -1);
    if (!versionCheck.ok) {
      this.rejectCommand(conn, msg, 'STATE_VERSION_MISMATCH', 'Your game state is outdated', true, versionCheck.currentVersion);
      return;
    }

    // Idempotency
    if (msg.requestId) {
      const { isDuplicate } = this.gameStateManager.checkIdempotency(state, conn.uid, msg.requestId);
      if (isDuplicate) {
        this.acceptCommand(conn, msg, 'game.command.discard', true);
        return;
      }
      this.gameStateManager.recordRequestId(state, conn.uid, msg.requestId);
    }

    // Process
    const discardPayload = (msg.payload ?? {}) as { cardIds?: string[] };
    const result = this.gameStateManager.applyDiscard(state, conn.uid, discardPayload.cardIds ?? []);

    if (!result.accepted) {
      this.rejectCommand(conn, msg, result.error ?? 'INVALID_CARD_COMBINATION', result.error ?? 'Invalid discard');
      return;
    }

    // Emit accepted
    this.acceptCommand(conn, msg, 'game.command.discard');

    // Broadcast state update
    this.broadcastStateToRoom(conn.roomId, conn.gameId, 'PLAYER_DISCARDED');

    // Check if round ended (last player has 0 cards)
    const currentPlayer = YanivEngine.getCurrentPlayer(state);
    if (currentPlayer && currentPlayer.hand.length === 0) {
      // Auto-end round
      this.endRoundFromEmptyHand(conn, state);
      return;
    }
  }

  // ── Draw ──────────────────────────────────────────────────────────────

  private handleDraw(socket: WebSocket, msg: WsEnvelope): void {
    const conn = this.getValidatedConnection(socket);
    if (!conn) return;

    const state = this.gameStateManager.getState(conn.gameId);
    if (!state) {
      this.rejectCommand(conn, msg, 'GAME_NOT_STARTED', 'Game not found');
      return;
    }

    // Version check
    const versionPayload = (msg.payload ?? {}) as { expectedVersion?: number };
    const versionCheck = this.gameStateManager.checkVersion(state, versionPayload.expectedVersion ?? -1);
    if (!versionCheck.ok) {
      this.rejectCommand(conn, msg, 'STATE_VERSION_MISMATCH', 'Your game state is outdated', true, versionCheck.currentVersion);
      return;
    }

    // Idempotency
    if (msg.requestId) {
      const { isDuplicate } = this.gameStateManager.checkIdempotency(state, conn.uid, msg.requestId);
      if (isDuplicate) {
        this.acceptCommand(conn, msg, 'game.command.draw', true);
        return;
      }
      this.gameStateManager.recordRequestId(state, conn.uid, msg.requestId);
    }

    // Process
    const drawPayload = (msg.payload ?? {}) as { source?: string; cardId?: string };
    const result = this.gameStateManager.applyDraw(
      state,
      conn.uid,
      (drawPayload.source ?? 'DECK') as 'DECK' | 'DISCARD',
      drawPayload.cardId,
    );

    if (!result.accepted) {
      this.rejectCommand(conn, msg, result.error ?? 'DRAW_SOURCE_NOT_ALLOWED', result.error ?? 'Invalid draw');
      return;
    }

    this.acceptCommand(conn, msg, 'game.command.draw');

    // Broadcast state update + turn started
    this.broadcastStateToRoom(conn.roomId, conn.gameId, 'PLAYER_DREW_CARD');

    const nextPlayer = YanivEngine.getCurrentPlayer(state);
    if (nextPlayer) {
      const turnEvent: GameTurnStartedPayload = {
        turnNumber: state.turnNumber,
        playerId: nextPlayer.uid,
        deadline: state.turnDeadline?.toISOString() ?? null,
        allowedActions: YanivEngine.getAllowedActions(state, nextPlayer.uid),
      };
      this.connectionManager.broadcastToRoom(
        conn.roomId,
        this.makeEnvelope('game.turn.started', conn.roomId, conn.gameId, undefined, turnEvent),
      );
    }
  }

  // ── Declare Yaniv ─────────────────────────────────────────────────────

  private handleDeclareYaniv(socket: WebSocket, msg: WsEnvelope): void {
    const conn = this.getValidatedConnection(socket);
    if (!conn) return;

    const state = this.gameStateManager.getState(conn.gameId);
    if (!state) {
      this.rejectCommand(conn, msg, 'GAME_NOT_STARTED', 'Game not found');
      return;
    }

    // Version check
    const versionPayload = (msg.payload ?? {}) as { expectedVersion?: number };
    const versionCheck = this.gameStateManager.checkVersion(state, versionPayload.expectedVersion ?? -1);
    if (!versionCheck.ok) {
      this.rejectCommand(conn, msg, 'STATE_VERSION_MISMATCH', 'Your game state is outdated', true, versionCheck.currentVersion);
      return;
    }

    // Idempotency
    if (msg.requestId) {
      const { isDuplicate } = this.gameStateManager.checkIdempotency(state, conn.uid, msg.requestId);
      if (isDuplicate) {
        this.acceptCommand(conn, msg, 'game.command.declare_yaniv', true);
        return;
      }
      this.gameStateManager.recordRequestId(state, conn.uid, msg.requestId);
    }

    // Process
    const result = this.gameStateManager.applyYaniv(state, conn.uid);

    if (!result.accepted) {
      this.rejectCommand(conn, msg, result.error ?? 'YANIV_NOT_ALLOWED', result.error ?? 'Cannot declare Yaniv');
      return;
    }

    this.acceptCommand(conn, msg, 'game.command.declare_yaniv');

    // Broadcast round ended
    const roundEvent: GameRoundEndedPayload = {
      roundNumber: state.roundNumber,
      declarerPlayerId: conn.uid,
      winnerPlayerId: result.winnerUid ?? '',
      resultType: result.resultType ?? 'YANIV_SUCCESS',
      revealedHands: (result.revealedHands ?? []).map((h) => ({
        playerId: h.playerId,
        cards: h.cards,
        handValue: h.handValue,
      })),
      scoreChanges: result.scoreChanges ?? [],
      nextRoundStartsAt: result.gameOver
        ? null
        : new Date(Date.now() + 5_000).toISOString(),
    };

    this.connectionManager.broadcastToRoom(
      conn.roomId,
      this.makeEnvelope('game.round.ended', conn.roomId, conn.gameId, undefined, roundEvent),
    );

    // Broadcast final state
    this.broadcastStateToRoom(conn.roomId, conn.gameId, 'ROUND_ENDED');

    if (result.gameOver) {
      const finalResult = this.buildGameEndedPayload(state);
      this.connectionManager.broadcastToRoom(
        conn.roomId,
        this.makeEnvelope('game.ended', conn.roomId, conn.gameId, undefined, finalResult),
      );
    } else {
      // Start new round after a delay
      setTimeout(() => {
        this.gameStateManager.startNewRound(state);
        this.broadcastStateToRoom(conn.roomId, conn.gameId, 'NEW_ROUND');

        const firstPlayer = YanivEngine.getCurrentPlayer(state);
        if (firstPlayer) {
          const turnEvent: GameTurnStartedPayload = {
            turnNumber: state.turnNumber,
            playerId: firstPlayer.uid,
            deadline: state.turnDeadline?.toISOString() ?? null,
            allowedActions: YanivEngine.getAllowedActions(state, firstPlayer.uid),
          };
          this.connectionManager.broadcastToRoom(
            conn.roomId,
            this.makeEnvelope('game.turn.started', conn.roomId, conn.gameId, undefined, turnEvent),
          );
        }
      }, 5_000);
    }
  }

  // ── Request Snapshot ──────────────────────────────────────────────────

  private handleRequestSnapshot(socket: WebSocket, msg: WsEnvelope): void {
    const conn = this.getValidatedConnection(socket);
    if (!conn) return;

    const snapshot = this.gameStateManager.buildSnapshot(conn.gameId, conn.uid);
    if (!snapshot) {
      this.sendError(socket, msg.requestId ?? '', 'GAME_NOT_STARTED', 'Game not found');
      return;
    }

    this.sendToSocket(socket, this.makeEnvelope('game.snapshot', conn.roomId, conn.gameId, msg.requestId, snapshot));
  }

  // ── Quick Chat ────────────────────────────────────────────────────────

  private handleQuickChat(socket: WebSocket, msg: WsEnvelope): void {
    const conn = this.getValidatedConnection(socket);
    if (!conn) return;

    const chatPayload = (msg.payload ?? {}) as { messageCode?: string };
    const chatEvent: QuickChatPayload = {
      playerId: conn.uid,
      messageCode: chatPayload.messageCode ?? 'GOOD_LUCK',
    };

    this.connectionManager.broadcastToRoom(
      conn.roomId,
      this.makeEnvelope('game.quick_chat', conn.roomId, conn.gameId, undefined, chatEvent),
    );
  }

  // ── Ping ──────────────────────────────────────────────────────────────

  private handlePing(socket: WebSocket, msg: WsEnvelope): void {
    this.sendToSocket(socket, this.makeEnvelope('connection.pong', undefined, undefined, msg.requestId, {}));
  }

  // ── Helpers ───────────────────────────────────────────────────────────

  private getValidatedConnection(socket: WebSocket): PlayerConnection | undefined {
    const socketId = (socket as any)['id'] as string | undefined;
    if (!socketId) return undefined;
    return this.connectionManager.getConnection(socketId);
  }

  private broadcastStateToRoom(roomId: string, gameId: string, reason: string): void {
    const conns = this.connectionManager.getConnectionsByRoom(roomId);
    for (const conn of conns) {
      const snapshot = this.gameStateManager.buildSnapshot(gameId, conn.uid);
      if (!snapshot) continue;

      const statePayload: GameStateUpdatedPayload = {
        reason,
        state: snapshot,
      };

      this.sendToSocket(
        conn.socket,
        this.makeEnvelope('game.state.updated', roomId, gameId, undefined, statePayload),
      );
    }
  }

  private acceptCommand(conn: PlayerConnection, msg: WsEnvelope, commandType: string, duplicate = false): void {
    const payload: GameCommandAcceptedPayload = { commandType };
    if (duplicate) payload.duplicate = true;

    this.sendToSocket(
      conn.socket,
      this.makeEnvelope('game.command.accepted', conn.roomId, conn.gameId, msg.requestId, payload),
    );
  }

  private rejectCommand(
    conn: PlayerConnection,
    msg: WsEnvelope,
    code: string,
    message: string,
    recoverable = false,
    currentVersion?: number,
  ): void {
    const payload: GameCommandRejectedPayload = {
      commandType: msg.type,
      code,
      message,
      recoverable,
      snapshotRequired: recoverable,
    };

    if (currentVersion !== undefined) {
      (payload as any).currentVersion = currentVersion;
    }

    this.sendToSocket(
      conn.socket,
      this.makeEnvelope('game.command.rejected', conn.roomId, conn.gameId, msg.requestId, payload),
    );
  }

  private sendError(socket: WebSocket, requestId: string, code: string, message: string): void {
    this.sendToSocket(socket, this.makeEnvelope('error', undefined, undefined, requestId, { code, message }));
  }

  private sendToSocket(socket: WebSocket, message: WsEnvelope): void {
    if (socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }

  private makeEnvelope<T>(
    type: string,
    roomId?: string,
    gameId?: string,
    requestId?: string,
    payload?: T,
  ): WsEnvelope<T> {
    return {
      type,
      eventId: `evt-${randomUUID().slice(0, 8)}`,
      requestId: requestId ?? null as unknown as undefined,
      roomId,
      gameId,
      serverTime: new Date().toISOString(),
      payload: payload ?? ({} as T),
    };
  }

  private buildGameEndedPayload(state: import('../engine/game-state.types').GameState): {
    winnerPlayerId: string;
    finalStandings: Array<{
      position: number;
      playerId: string;
      displayName: string;
      score: number;
      coinsChange: number;
    }>;
    potAwarded: number;
  } {
    const sorted = [...state.players].sort((a, b) => a.score - b.score);
    return {
      winnerPlayerId: sorted[0]?.uid ?? '',
      finalStandings: sorted.map((p, i) => ({
        position: i + 1,
        playerId: p.uid,
        displayName: p.displayName,
        score: p.score,
        coinsChange: i === 0 ? state.rules.scoreLimit : 0,
      })),
      potAwarded: 0,
    };
  }

  private endRoundFromEmptyHand(conn: PlayerConnection, state: import('../engine/game-state.types').GameState): void {
    const emptyPlayer = state.players.find((p) => p.hand.length === 0);
    if (!emptyPlayer) return;

    const result = this.gameStateManager.applyYaniv(state, emptyPlayer.uid);
    if (!result.accepted) return;

    const roundEvent: GameRoundEndedPayload = {
      roundNumber: state.roundNumber,
      declarerPlayerId: emptyPlayer.uid,
      winnerPlayerId: result.winnerUid ?? '',
      resultType: result.resultType ?? 'YANIV_SUCCESS',
      revealedHands: (result.revealedHands ?? []).map((h) => ({
        playerId: h.playerId,
        cards: h.cards,
        handValue: h.handValue,
      })),
      scoreChanges: result.scoreChanges ?? [],
      nextRoundStartsAt: result.gameOver
        ? null
        : new Date(Date.now() + 5_000).toISOString(),
    };

    this.connectionManager.broadcastToRoom(
      conn.roomId,
      this.makeEnvelope('game.round.ended', conn.roomId, conn.gameId, undefined, roundEvent),
    );

    this.broadcastStateToRoom(conn.roomId, conn.gameId, 'ROUND_ENDED');

    if (result.gameOver) {
      const finalResult = this.buildGameEndedPayload(state);
      this.connectionManager.broadcastToRoom(
        conn.roomId,
        this.makeEnvelope('game.ended', conn.roomId, conn.gameId, undefined, finalResult),
      );
    } else {
      setTimeout(() => {
        this.gameStateManager.startNewRound(state);
        this.broadcastStateToRoom(conn.roomId, conn.gameId, 'NEW_ROUND');

        const firstPlayer = YanivEngine.getCurrentPlayer(state);
        if (firstPlayer) {
          const turnEvent: GameTurnStartedPayload = {
            turnNumber: state.turnNumber,
            playerId: firstPlayer.uid,
            deadline: state.turnDeadline?.toISOString() ?? null,
            allowedActions: YanivEngine.getAllowedActions(state, firstPlayer.uid),
          };
          this.connectionManager.broadcastToRoom(
            conn.roomId,
            this.makeEnvelope('game.turn.started', conn.roomId, conn.gameId, undefined, turnEvent),
          );
        }
      }, 5_000);
    }
  }
}
