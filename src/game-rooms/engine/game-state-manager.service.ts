import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import {
  GameFinalResult,
  GameFinalResultDocument,
  RoundResult,
  RoundResultDocument,
} from '../entities/game-result.entity';
import { GameRoom, GameRoomDocument } from '../entities/game-room.entity';

import {
  Card,
  ConnectionStatus,
  DEFAULT_RULES,
  GamePhase,
  GameRules,
  GameState,
  GameStatus,
  PlayerGameState,
  RevealedHand,
  ScoreChange,
  SnapshotPlayer,
  SnapshotRoom,
  SnapshotSelf,
  SnapshotTable,
  GameSnapshot,
  ResultType,
} from './game-state.types';
import { YanivEngine } from './yaniv-engine';

@Injectable()
export class GameStateManagerService {
  private readonly logger = new Logger(GameStateManagerService.name);

  /** In-memory active game states keyed by gameId. */
  private readonly games = new Map<string, GameState>();

  constructor(
    @InjectModel(GameRoom.name)
    private readonly gameRooms: Model<GameRoomDocument>,
    @InjectModel(RoundResult.name)
    private readonly roundResults: Model<RoundResultDocument>,
    @InjectModel(GameFinalResult.name)
    private readonly gameFinalResults: Model<GameFinalResultDocument>,
  ) {}

  // ── Getters ───────────────────────────────────────────────────────────

  getState(gameId: string): GameState | undefined {
    return this.games.get(gameId);
  }

  getGameIdByRoomId(roomId: string): string | undefined {
    for (const [gameId, state] of this.games) {
      if (state.roomId === roomId) return gameId;
    }
    return undefined;
  }

  // ── Create Game ───────────────────────────────────────────────────────

  async createGame(
    roomId: string,
    players: Array<{ uid: string; displayName: string; avatarUrl: string | null; seat: number }>,
    settings: Partial<GameRules> = {},
  ): Promise<GameState> {
    const rules = { ...DEFAULT_RULES, ...settings };
    const gameId = `game-${String(Date.now())}-${String(Math.random()).slice(2, 8)}`;

    let deck = YanivEngine.createDeck(rules.allowJoker);
    deck = YanivEngine.shuffleDeck(deck);
    const { hands, remaining } = YanivEngine.dealCards(deck, players.length, rules.startingCardCount);

    const playerStates: PlayerGameState[] = players.map((p, i) => ({
      uid: p.uid,
      displayName: p.displayName,
      avatarUrl: p.avatarUrl,
      seat: p.seat,
      hand: hands[i]!,
      score: 0,
      connectionStatus: ConnectionStatus.CONNECTED,
      isHost: i === 0,
      isConnected: true,
    }));

    // Flip the first card from the remaining deck to start the discard pile
    const firstDiscard = remaining.length > 0 ? [remaining.pop()!] : [];

    const state: GameState = {
      gameId,
      roomId,
      version: 1,
      status: GameStatus.IN_PROGRESS,
      phase: GamePhase.WAITING_FOR_DISCARD,
      roundNumber: 1,
      turnNumber: 1,
      currentPlayerIndex: 0,
      turnDeadline:
        rules.turnDurationSeconds > 0
          ? new Date(Date.now() + rules.turnDurationSeconds * 1000)
          : null,
      players: playerStates,
      table: {
        deck: remaining,
        discardPile: [...firstDiscard],
        lastDiscardGroup: [...firstDiscard],
        drawableDiscardCardIds: firstDiscard.map((c) => c.cardId),
      },
      rules,
      pendingCommands: new Map(),
      recentRequestIds: new Map(),
    };

    this.games.set(gameId, state);

    // Persist to MongoDB
    await this.gameRooms.create({
      roomId,
      gameId,
      hostUid: players[0]?.uid ?? '',
      stake: 0,
      pot: 0,
      maxPlayers: rules.maximumPlayers,
      status: GameStatus.IN_PROGRESS,
      players: players.map((p) => ({
        uid: p.uid,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        seat: p.seat,
      })),
      currentRound: 1,
      version: 1,
      settings: {
        turnDurationSeconds: rules.turnDurationSeconds,
        yanivMaximumHandValue: rules.yanivMaximumHandValue,
        scoreLimit: rules.scoreLimit,
        allowJoker: rules.allowJoker,
        assafPenalty: rules.assafPenalty,
      },
    });

    this.logger.log(`Game ${gameId} created for room ${roomId} with ${players.length} players`);
    return state;
  }

  // ── Build Player-Specific Snapshot ────────────────────────────────────

  buildSnapshot(gameId: string, playerId: string): GameSnapshot | null {
    const state = this.games.get(gameId);
    if (!state) return null;

    const currentPlayer = YanivEngine.getCurrentPlayer(state);

    const players: SnapshotPlayer[] = state.players.map((p) => ({
      playerId: p.uid,
      displayName: p.displayName,
      avatarUrl: p.avatarUrl,
      seat: p.seat,
      cardCount: p.hand.length,
      score: p.score,
      connectionStatus: p.connectionStatus,
      isHost: p.isHost,
    }));

    const self = state.players.find((p) => p.uid === playerId);
    const selfView: SnapshotSelf = self
      ? {
          playerId: self.uid,
          hand: [...self.hand],
          handValue: YanivEngine.calculateHandValue(self.hand),
        }
      : { playerId: playerId, hand: [], handValue: 0 };

    const table: SnapshotTable = {
      deckCardCount: state.table.deck.length,
      lastDiscardGroup: [...state.table.lastDiscardGroup],
      drawableDiscardCardIds: [...state.table.drawableDiscardCardIds],
    };

    const room: SnapshotRoom = {
      stake: 0,
      pot: 0,
      hostPlayerId: state.players.find((p) => p.isHost)?.uid ?? '',
    };

    const allowedActions = YanivEngine.getAllowedActions(state, playerId);

    return {
      schemaVersion: 1,
      roomId: state.roomId,
      gameId: state.gameId,
      version: state.version,
      status: state.status,
      phase: state.phase,
      roundNumber: state.roundNumber,
      turnNumber: state.turnNumber,
      currentTurnPlayerId: currentPlayer?.uid ?? '',
      turnDeadline: state.turnDeadline?.toISOString() ?? null,
      room,
      players,
      table,
      self: selfView,
      allowedActions,
      rules: state.rules,
    };
  }

  // ── Idempotency ───────────────────────────────────────────────────────

  checkIdempotency(
    state: GameState,
    playerId: string,
    requestId: string,
  ): { isDuplicate: boolean } {
    const lastId = state.recentRequestIds.get(playerId);
    if (lastId === requestId) {
      return { isDuplicate: true };
    }
    return { isDuplicate: false };
  }

  recordRequestId(state: GameState, playerId: string, requestId: string): void {
    state.recentRequestIds.set(playerId, requestId);
  }

  // ── Version Check ─────────────────────────────────────────────────────

  checkVersion(state: GameState, expectedVersion: number): { ok: boolean; currentVersion: number } {
    return { ok: state.version === expectedVersion, currentVersion: state.version };
  }

  // ── Apply Discard ─────────────────────────────────────────────────────

  applyDiscard(
    state: GameState,
    playerId: string,
    cardIds: string[],
  ): { accepted: boolean; error?: string } {
    const player = state.players.find((p) => p.uid === playerId);
    if (!player) return { accepted: false, error: 'Player not in game' };

    // Must be current player
    const currentPlayer = YanivEngine.getCurrentPlayer(state);
    if (currentPlayer?.uid !== playerId) {
      return { accepted: false, error: 'NOT_YOUR_TURN' };
    }

    // Must be in discard phase
    if (state.phase !== GamePhase.WAITING_FOR_DISCARD) {
      return { accepted: false, error: 'ACTION_NOT_ALLOWED' };
    }

    // Validate combination
    const validation = YanivEngine.validateDiscard(player.hand, cardIds);
    if (!validation.valid) {
      return { accepted: false, error: validation.error };
    }

    // Remove cards from hand
    const discardedCards: Card[] = [];
    for (const cardId of cardIds) {
      const idx = player.hand.findIndex((c) => c.cardId === cardId);
      if (idx !== -1) {
        discardedCards.push(player.hand.splice(idx, 1)[0]!);
      }
    }

    // Add to discard pile
    state.table.discardPile.push(...discardedCards);
    state.table.lastDiscardGroup = discardedCards;
    state.table.drawableDiscardCardIds = YanivEngine.getDrawableDiscardCardIds(discardedCards);

    // Advance version and phase
    state.version++;
    state.phase = GamePhase.WAITING_FOR_DRAW;

    return { accepted: true };
  }

  // ── Apply Draw ────────────────────────────────────────────────────────

  applyDraw(
    state: GameState,
    playerId: string,
    source: 'DECK' | 'DISCARD',
    cardId?: string,
  ): { accepted: boolean; card?: Card; error?: string } {
    const player = state.players.find((p) => p.uid === playerId);
    if (!player) return { accepted: false, error: 'Player not in game' };

    const currentPlayer = YanivEngine.getCurrentPlayer(state);
    if (currentPlayer?.uid !== playerId) {
      return { accepted: false, error: 'NOT_YOUR_TURN' };
    }

    if (state.phase !== GamePhase.WAITING_FOR_DRAW) {
      return { accepted: false, error: 'ACTION_NOT_ALLOWED' };
    }

    let drawnCard: Card | null = null;

    if (source === 'DECK') {
      drawnCard = YanivEngine.drawFromDeck(state);
      if (!drawnCard) {
        // Deck empty — reshuffle discard pile (except top card)
        if (state.table.discardPile.length > 1) {
          const topCard = state.table.discardPile.pop()!;
          const reshuffled = YanivEngine.shuffleDeck(state.table.discardPile);
          state.table.discardPile = [topCard];
          state.table.lastDiscardGroup = [topCard];
          state.table.drawableDiscardCardIds = [topCard.cardId];
          state.table.deck = reshuffled;
          drawnCard = state.table.deck.pop()!;
        } else {
          return { accepted: false, error: 'No cards available to draw' };
        }
      }
    } else if (source === 'DISCARD') {
      if (!cardId) return { accepted: false, error: 'cardId required for discard draw' };
      drawnCard = YanivEngine.drawFromDiscard(state, cardId);
      if (!drawnCard) {
        return { accepted: false, error: 'DISCARD_CARD_NOT_DRAWABLE' };
      }
      // Clear drawable cards after drawing from discard
      state.table.drawableDiscardCardIds = [];
      state.table.lastDiscardGroup = [];
    } else {
      return { accepted: false, error: 'DRAW_SOURCE_NOT_ALLOWED' };
    }

    // Add card to hand
    player.hand.push(drawnCard);

    // Advance to next turn
    YanivEngine.moveToNextTurn(state);
    state.phase = GamePhase.WAITING_FOR_DISCARD;

    // Clear drawable state for next turn
    state.table.drawableDiscardCardIds = [];
    state.table.lastDiscardGroup = [];

    state.version++;

    return { accepted: true, card: drawnCard };
  }

  // ── Apply Yaniv Declaration ───────────────────────────────────────────

  applyYaniv(
    state: GameState,
    playerId: string,
  ): {
    accepted: boolean;
    resultType?: ResultType;
    scoreChanges?: ScoreChange[];
    revealedHands?: RevealedHand[];
    winnerUid?: string;
    gameOver?: boolean;
    error?: string;
  } {
    const player = state.players.find((p) => p.uid === playerId);
    if (!player) return { accepted: false, error: 'Player not in game' };

    const currentPlayer = YanivEngine.getCurrentPlayer(state);
    if (currentPlayer?.uid !== playerId) {
      return { accepted: false, error: 'NOT_YOUR_TURN' };
    }

    // Check if Yaniv is allowed
    if (!YanivEngine.canDeclareYaniv(player.hand, state.rules.yanivMaximumHandValue)) {
      return { accepted: false, error: 'YANIV_NOT_ALLOWED' };
    }

    // Check for Assaf
    const assafCheck = YanivEngine.checkAssaf(playerId, state.players);
    const resultType = assafCheck.assafTriggered ? ResultType.ASSAF : ResultType.YANIV_SUCCESS;

    // Calculate scores
    const { scoreChanges, winnerUid } = YanivEngine.calculateRoundScores(state, playerId, resultType);

    // Apply score changes
    for (const change of scoreChanges) {
      const p = state.players.find((pp) => pp.uid === change.playerId);
      if (p) p.score = change.newScore;
    }

    // Reveal hands
    const revealedHands = YanivEngine.revealHands(state.players);

    state.version++;
    state.phase = GamePhase.ROUND_ENDED;
    state.status = GameStatus.IN_PROGRESS;

    // Check game over
    const gameOver = YanivEngine.isGameOver(state.players, state.rules.scoreLimit);

    // Persist round result
    this.persistRoundResult(state.gameId, {
      roundNumber: state.roundNumber,
      declarerPlayerId: playerId,
      winnerPlayerId: winnerUid,
      resultType,
      revealedHands,
      scoreChanges,
    });

    if (gameOver) {
      state.status = GameStatus.FINISHED;
      state.phase = GamePhase.GAME_ENDED;

      const finalResult = this.buildFinalResult(state);
      this.persistGameResult(state.gameId, finalResult);

      return {
        accepted: true,
        resultType,
        scoreChanges,
        revealedHands,
        winnerUid,
        gameOver: true,
      };
    }

    return {
      accepted: true,
      resultType,
      scoreChanges,
      revealedHands,
      winnerUid,
      gameOver: false,
    };
  }

  // ── Start New Round ───────────────────────────────────────────────────

  startNewRound(state: GameState): void {
    state.roundNumber++;
    state.turnNumber = 1;
    state.currentPlayerIndex = 0;
    state.phase = GamePhase.WAITING_FOR_DISCARD;
    state.status = GameStatus.IN_PROGRESS;

    // Rebuild deck
    let deck = YanivEngine.createDeck(state.rules.allowJoker);
    deck = YanivEngine.shuffleDeck(deck);
    const { hands, remaining } = YanivEngine.dealCards(
      deck,
      state.players.length,
      state.rules.startingCardCount,
    );

    for (let i = 0; i < state.players.length; i++) {
      state.players[i]!.hand = hands[i]!;
    }

    // Flip first card
    const firstDiscard = remaining.length > 0 ? [remaining.pop()!] : [];
    state.table.deck = remaining;
    state.table.discardPile = [...firstDiscard];
    state.table.lastDiscardGroup = [...firstDiscard];
    state.table.drawableDiscardCardIds = firstDiscard.map((c) => c.cardId);

    if (state.rules.turnDurationSeconds > 0) {
      state.turnDeadline = new Date(Date.now() + state.rules.turnDurationSeconds * 1000);
    } else {
      state.turnDeadline = null;
    }

    state.version++;
  }

  // ── Connection Handling ───────────────────────────────────────────────

  handleDisconnect(gameId: string, playerId: string): void {
    const state = this.games.get(gameId);
    if (!state) return;

    const player = state.players.find((p) => p.uid === playerId);
    if (player) {
      player.connectionStatus = ConnectionStatus.RECONNECTING;
      player.isConnected = false;
      state.version++;
    }
  }

  handleReconnect(gameId: string, playerId: string): void {
    const state = this.games.get(gameId);
    if (!state) return;

    const player = state.players.find((p) => p.uid === playerId);
    if (player) {
      player.connectionStatus = ConnectionStatus.CONNECTED;
      player.isConnected = true;
      state.version++;
    }
  }

  // ── Leave Game ────────────────────────────────────────────────────────

  handlePlayerLeave(
    gameId: string,
    playerId: string,
  ): { forfeited: boolean; gameOver: boolean } {
    const state = this.games.get(gameId);
    if (!state) return { forfeited: false, gameOver: false };

    const player = state.players.find((p) => p.uid === playerId);
    if (!player) return { forfeited: false, gameOver: false };

    player.connectionStatus = ConnectionStatus.FORFEITED;
    player.isConnected = false;
    state.version++;

    // If the leaving player was the current turn player, advance
    const currentPlayer = YanivEngine.getCurrentPlayer(state);
    if (currentPlayer?.uid === playerId) {
      YanivEngine.moveToNextTurn(state);
      state.phase = GamePhase.WAITING_FOR_DISCARD;
      state.version++;
    }

    // Check if enough players remain
    const connectedPlayers = state.players.filter(
      (p) => p.connectionStatus !== ConnectionStatus.FORFEITED,
    );
    if (connectedPlayers.length < state.rules.minimumPlayers) {
      state.status = GameStatus.FINISHED;
      state.phase = GamePhase.GAME_ENDED;

      const finalResult = this.buildFinalResult(state);
      this.persistGameResult(gameId, finalResult);

      return { forfeited: true, gameOver: true };
    }

    return { forfeited: true, gameOver: false };
  }

  // ── Helpers ───────────────────────────────────────────────────────────

  private buildFinalResult(
    state: GameState,
  ): {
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
    const standings = sorted.map((p, i) => ({
      position: i + 1,
      playerId: p.uid,
      displayName: p.displayName,
      score: p.score,
      coinsChange: i === 0 ? state.rules.scoreLimit : 0,
    }));

    return {
      winnerPlayerId: sorted[0]?.uid ?? '',
      finalStandings: standings,
      potAwarded: 0,
    };
  }

  private async persistRoundResult(
    gameId: string,
    data: {
      roundNumber: number;
      declarerPlayerId: string;
      winnerPlayerId: string;
      resultType: ResultType;
      revealedHands: RevealedHand[];
      scoreChanges: ScoreChange[];
    },
  ): Promise<void> {
    try {
      await this.roundResults.create({
        gameId,
        roomId: this.games.get(gameId)?.roomId ?? '',
        ...data,
      });
    } catch (err) {
      this.logger.error(`Failed to persist round result: ${(err as Error).message}`);
    }
  }

  private async persistGameResult(
    gameId: string,
    data: {
      winnerPlayerId: string;
      finalStandings: Array<{
        position: number;
        playerId: string;
        displayName: string;
        score: number;
        coinsChange: number;
      }>;
      potAwarded: number;
    },
  ): Promise<void> {
    try {
      await this.gameFinalResults.create({
        gameId,
        roomId: this.games.get(gameId)?.roomId ?? '',
        ...data,
        finishedAt: new Date(),
      });
    } catch (err) {
      this.logger.error(`Failed to persist game result: ${(err as Error).message}`);
    }
  }
}
