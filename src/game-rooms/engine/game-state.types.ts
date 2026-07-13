// ── Enums ────────────────────────────────────────────────────────────────────

export enum Suit {
  HEARTS = 'HEARTS',
  DIAMONDS = 'DIAMONDS',
  CLUBS = 'CLUBS',
  SPADES = 'SPADES',
  JOKER = 'JOKER',
}

export enum Rank {
  ACE = 'ACE',
  TWO = 'TWO',
  THREE = 'THREE',
  FOUR = 'FOUR',
  FIVE = 'FIVE',
  SIX = 'SIX',
  SEVEN = 'SEVEN',
  EIGHT = 'EIGHT',
  NINE = 'NINE',
  TEN = 'TEN',
  JACK = 'JACK',
  QUEEN = 'QUEEN',
  KING = 'KING',
  JOKER = 'JOKER',
}

export enum GameStatus {
  WAITING = 'WAITING',
  IN_PROGRESS = 'IN_PROGRESS',
  FINISHED = 'FINISHED',
}

export enum GamePhase {
  WAITING_FOR_DISCARD = 'WAITING_FOR_DISCARD',
  WAITING_FOR_DRAW = 'WAITING_FOR_DRAW',
  WAITING_FOR_TURN = 'WAITING_FOR_TURN',
  ROUND_ENDED = 'ROUND_ENDED',
  GAME_ENDED = 'GAME_ENDED',
}

export enum DrawSource {
  DECK = 'DECK',
  DISCARD = 'DISCARD',
}

export enum ResultType {
  YANIV_SUCCESS = 'YANIV_SUCCESS',
  ASSAF = 'ASSAF',
  PLAYER_FORFEIT = 'PLAYER_FORFEIT',
  ROUND_CANCELLED = 'ROUND_CANCELLED',
}

export enum ConnectionStatus {
  CONNECTED = 'CONNECTED',
  RECONNECTING = 'RECONNECTING',
  DISCONNECTED = 'DISCONNECTED',
  FORFEITED = 'FORFEITED',
}

// ── Core Models ──────────────────────────────────────────────────────────────

export interface Card {
  cardId: string;
  suit: Suit;
  rank: Rank;
  value: number;
}

export interface PlayerGameState {
  uid: string;
  displayName: string;
  avatarUrl: string | null;
  seat: number;
  hand: Card[];
  score: number;
  connectionStatus: ConnectionStatus;
  isHost: boolean;
  isConnected: boolean;
}

export interface TableState {
  deck: Card[];
  discardPile: Card[];
  lastDiscardGroup: Card[];
  drawableDiscardCardIds: string[];
}

export interface GameRules {
  minimumPlayers: number;
  maximumPlayers: number;
  startingCardCount: number;
  yanivMaximumHandValue: number;
  assafPenalty: number;
  scoreLimit: number;
  turnDurationSeconds: number;
  allowJoker: boolean;
}

export interface PendingCommand {
  requestId: string;
  commandType: string;
  timestamp: number;
}

// ── In-Memory Game State ─────────────────────────────────────────────────────

export interface GameState {
  gameId: string;
  roomId: string;
  version: number;
  status: GameStatus;
  phase: GamePhase;
  roundNumber: number;
  turnNumber: number;
  currentPlayerIndex: number;
  turnDeadline: Date | null;
  players: PlayerGameState[];
  table: TableState;
  rules: GameRules;
  pendingCommands: Map<string, PendingCommand>;
  recentRequestIds: Map<string, string>;
}

// ── Snapshot (player-specific, sent to clients) ──────────────────────────────

export interface SnapshotPlayer {
  playerId: string;
  displayName: string;
  avatarUrl: string | null;
  seat: number;
  cardCount: number;
  score: number;
  connectionStatus: ConnectionStatus;
  isHost: boolean;
}

export interface SnapshotSelf {
  playerId: string;
  hand: Card[];
  handValue: number;
}

export interface SnapshotTable {
  deckCardCount: number;
  lastDiscardGroup: Card[];
  drawableDiscardCardIds: string[];
}

export interface SnapshotRoom {
  stake: number;
  pot: number;
  hostPlayerId: string;
}

export interface GameSnapshot {
  schemaVersion: number;
  roomId: string;
  gameId: string;
  version: number;
  status: GameStatus;
  phase: GamePhase;
  roundNumber: number;
  turnNumber: number;
  currentTurnPlayerId: string;
  turnDeadline: string | null;
  room: SnapshotRoom;
  players: SnapshotPlayer[];
  table: SnapshotTable;
  self: SnapshotSelf;
  allowedActions: string[];
  rules: GameRules;
}

// ── Score Change ─────────────────────────────────────────────────────────────

export interface ScoreChange {
  playerId: string;
  previousScore: number;
  roundPoints: number;
  newScore: number;
}

export interface RevealedHand {
  playerId: string;
  cards: Card[];
  handValue: number;
}

// ── Game Rules Defaults ──────────────────────────────────────────────────────

export const DEFAULT_RULES: GameRules = {
  minimumPlayers: 2,
  maximumPlayers: 5,
  startingCardCount: 5,
  yanivMaximumHandValue: 7,
  assafPenalty: 30,
  scoreLimit: 200,
  turnDurationSeconds: 30,
  allowJoker: true,
};

// ── Card Value Map ───────────────────────────────────────────────────────────

export const CARD_VALUES: Record<Rank, number> = {
  [Rank.ACE]: 1,
  [Rank.TWO]: 2,
  [Rank.THREE]: 3,
  [Rank.FOUR]: 4,
  [Rank.FIVE]: 5,
  [Rank.SIX]: 6,
  [Rank.SEVEN]: 7,
  [Rank.EIGHT]: 8,
  [Rank.NINE]: 9,
  [Rank.TEN]: 10,
  [Rank.JACK]: 10,
  [Rank.QUEEN]: 10,
  [Rank.KING]: 10,
  [Rank.JOKER]: 0,
};
