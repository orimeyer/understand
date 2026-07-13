import type { Card, GameSnapshot } from '../engine/game-state.types';

export type { GameSnapshot } from '../engine/game-state.types';

// ── WebSocket Envelope ───────────────────────────────────────────────────────

export interface WsEnvelope<T = unknown> {
  type: string;
  eventId?: string;
  requestId?: string;
  roomId?: string;
  gameId?: string;
  version?: number;
  serverTime?: string;
  payload: T;
}

// ── Client Commands ──────────────────────────────────────────────────────────

export interface ConnectionAuthenticatePayload {
  accessToken: string;
}

export interface RoomSubscribePayload {
  lastKnownVersion: number;
}

export interface GameCommandDiscardPayload {
  cardIds: string[];
}

export interface GameCommandDrawPayload {
  source: 'DECK' | 'DISCARD';
  cardId?: string;
}

export interface GameCommandRequestSnapshotPayload {
  lastKnownVersion: number;
}

export interface GameCommandQuickChatPayload {
  messageCode: string;
}

export interface ConnectionPingPayload {
  clientTime: string;
}

// ── Server Event Payloads ────────────────────────────────────────────────────

export interface ConnectionAuthenticatedPayload {
  playerId: string;
  connectionId: string;
}

export interface ConnectionPongPayload {}

export interface RoomSubscribedPayload {
  gameId: string;
  currentVersion: number;
  snapshotRequired: boolean;
}

export interface GameStateUpdatedPayload {
  reason: string;
  state: GameSnapshot;
}

export interface GameCommandAcceptedPayload {
  commandType: string;
  duplicate?: boolean;
}

export interface GameCommandRejectedPayload {
  commandType: string;
  code: string;
  message: string;
  recoverable: boolean;
  snapshotRequired: boolean;
}

export interface GameTurnStartedPayload {
  turnNumber: number;
  playerId: string;
  deadline: string | null;
  allowedActions: string[];
}

export interface RevealedHandCard {
  cardId: string;
  suit: string;
  rank: string;
  value: number;
}

export interface RevealedHand {
  playerId: string;
  cards: RevealedHandCard[];
  handValue: number;
}

export interface ScoreChange {
  playerId: string;
  previousScore: number;
  roundPoints: number;
  newScore: number;
}

export interface GameRoundEndedPayload {
  roundNumber: number;
  declarerPlayerId: string;
  winnerPlayerId: string;
  resultType: string;
  revealedHands: RevealedHand[];
  scoreChanges: ScoreChange[];
  nextRoundStartsAt: string | null;
}

export interface FinalStanding {
  position: number;
  playerId: string;
  displayName: string;
  score: number;
  coinsChange: number;
}

export interface GameEndedPayload {
  winnerPlayerId: string;
  finalStandings: FinalStanding[];
  potAwarded: number;
}

export interface GamePlayerConnectionChangedPayload {
  playerId: string;
  connectionStatus: string;
  reconnectDeadline: string | null;
}

export interface GamePausedPayload {
  reason: string;
  playerId: string;
}

export interface GameResumedPayload {}

export interface QuickChatPayload {
  playerId: string;
  messageCode: string;
}
