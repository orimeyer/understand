import { Injectable, Logger } from '@nestjs/common';
import { WebSocket } from 'ws';

import type { WsEnvelope } from './ws.types';

export interface PlayerConnection {
  socket: WebSocket;
  socketId: string;
  uid: string;
  roomId: string;
  gameId: string;
  connectionId: string;
  authenticatedAt: Date;
}

@Injectable()
export class ConnectionManagerService {
  private readonly logger = new Logger(ConnectionManagerService.name);

  /** socketId → connection info */
  private readonly connections = new Map<string, PlayerConnection>();

  /** roomId → Set<socketId> */
  private readonly roomSockets = new Map<string, Set<string>>();

  /** roomId:uid → socketId (for targeting a specific player) */
  private readonly playerSockets = new Map<string, string>();

  // ── Register ──────────────────────────────────────────────────────────

  addConnection(
    socket: WebSocket,
    socketId: string,
    uid: string,
    roomId: string,
    gameId: string,
    connectionId: string,
  ): void {
    // Remove any existing connection for this player in this room
    this.removeByUid(roomId, uid);

    const conn: PlayerConnection = {
      socket,
      socketId,
      uid,
      roomId,
      gameId,
      connectionId,
      authenticatedAt: new Date(),
    };

    this.connections.set(socketId, conn);

    // Add to room set
    if (!this.roomSockets.has(roomId)) {
      this.roomSockets.set(roomId, new Set());
    }
    this.roomSockets.get(roomId)!.add(socketId);

    // Map player to socket
    this.playerSockets.set(`${roomId}:${uid}`, socketId);

    this.logger.log(`Player ${uid} connected to room ${roomId} (socket ${socketId})`);
  }

  // ── Remove ────────────────────────────────────────────────────────────

  removeConnection(socketId: string): void {
    const conn = this.connections.get(socketId);
    if (!conn) return;

    this.roomSockets.get(conn.roomId)?.delete(socketId);
    this.playerSockets.delete(`${conn.roomId}:${conn.uid}`);
    this.connections.delete(socketId);

    this.logger.log(`Player ${conn.uid} disconnected from room ${conn.roomId}`);
  }

  private removeByUid(roomId: string, uid: string): void {
    const existingSocketId = this.playerSockets.get(`${roomId}:${uid}`);
    if (existingSocketId) {
      const existing = this.connections.get(existingSocketId);
      if (existing) {
        existing.socket.close(4002, 'Replaced by new connection');
      }
      this.connections.delete(existingSocketId);
      this.roomSockets.get(roomId)?.delete(existingSocketId);
      this.playerSockets.delete(`${roomId}:${uid}`);
    }
  }

  // ── Queries ───────────────────────────────────────────────────────────

  getConnection(socketId: string): PlayerConnection | undefined {
    return this.connections.get(socketId);
  }

  getConnectionByUid(roomId: string, uid: string): PlayerConnection | undefined {
    const socketId = this.playerSockets.get(`${roomId}:${uid}`);
    return socketId ? this.connections.get(socketId) : undefined;
  }

  getConnectionsByRoom(roomId: string): PlayerConnection[] {
    const socketIds = this.roomSockets.get(roomId);
    if (!socketIds) return [];

    const conns: PlayerConnection[] = [];
    for (const sid of socketIds) {
      const conn = this.connections.get(sid);
      if (conn) conns.push(conn);
    }
    return conns;
  }

  getConnectedUids(roomId: string): string[] {
    return this.getConnectionsByRoom(roomId).map((c) => c.uid);
  }

  // ── Messaging ─────────────────────────────────────────────────────────

  sendToSocket(socket: WebSocket, message: WsEnvelope): void {
    if (socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }

  sendToPlayer(roomId: string, uid: string, message: WsEnvelope): void {
    const conn = this.getConnectionByUid(roomId, uid);
    if (conn) {
      this.sendToSocket(conn.socket, message);
    }
  }

  broadcastToRoom(roomId: string, message: WsEnvelope, excludeUid?: string): void {
    const conns = this.getConnectionsByRoom(roomId);
    for (const conn of conns) {
      if (excludeUid && conn.uid === excludeUid) continue;
      this.sendToSocket(conn.socket, message);
    }
  }

  // ── Cleanup ───────────────────────────────────────────────────────────

  getGameIdForSocket(socketId: string): string | undefined {
    return this.connections.get(socketId)?.gameId;
  }

  getRoomIdForSocket(socketId: string): string | undefined {
    return this.connections.get(socketId)?.roomId;
  }

  getUidForSocket(socketId: string): string | undefined {
    return this.connections.get(socketId)?.uid;
  }
}
