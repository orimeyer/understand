import { randomInt } from 'node:crypto';

import {
  CARD_VALUES,
  type Card,
  type GameRules,
  type GameState,
  type PlayerGameState,
  Rank,
  ResultType,
  Suit,
} from './game-state.types';

/**
 * Pure game logic for Yaniv. No side effects, no DB access.
 * All methods are stateless — they take inputs and return results.
 */
export class YanivEngine {
  // ── Deck ──────────────────────────────────────────────────────────────

  static createDeck(allowJoker: boolean): Card[] {
    const cards: Card[] = [];
    let cardId = 1;

    const suits = [Suit.HEARTS, Suit.DIAMONDS, Suit.CLUBS, Suit.SPADES];
    const ranks = [
      Rank.ACE, Rank.TWO, Rank.THREE, Rank.FOUR, Rank.FIVE, Rank.SIX,
      Rank.SEVEN, Rank.EIGHT, Rank.NINE, Rank.TEN, Rank.JACK, Rank.QUEEN, Rank.KING,
    ];

    for (const suit of suits) {
      for (const rank of ranks) {
        cards.push({
          cardId: `card-${String(cardId++)}`,
          suit,
          rank,
          value: CARD_VALUES[rank]!,
        });
      }
    }

    if (allowJoker) {
      cards.push({
        cardId: `card-${String(cardId++)}`,
        suit: Suit.JOKER,
        rank: Rank.JOKER,
        value: 0,
      });
      cards.push({
        cardId: `card-${String(cardId++)}`,
        suit: Suit.JOKER,
        rank: Rank.JOKER,
        value: 0,
      });
    }

    return cards;
  }

  static shuffleDeck(deck: Card[]): Card[] {
    const shuffled = [...deck];
    // Fisher-Yates shuffle using crypto random
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [shuffled[i]!, shuffled[j]!] = [shuffled[j]!, shuffled[i]!];
    }
    return shuffled;
  }

  static dealCards(
    deck: Card[],
    playerCount: number,
    cardsPerPlayer: number,
  ): { hands: Card[][]; remaining: Card[] } {
    const hands: Card[][] = [];
    let idx = 0;
    for (let p = 0; p < playerCount; p++) {
      const hand: Card[] = [];
      for (let c = 0; c < cardsPerPlayer; c++) {
        hand.push(deck[idx++]!);
      }
      hands.push(hand);
    }
    return { hands, remaining: deck.slice(idx) };
  }

  // ── Hand Value ────────────────────────────────────────────────────────

  static calculateHandValue(hand: Card[]): number {
    return hand.reduce((sum, card) => sum + card.value, 0);
  }

  // ── Discard Validation ────────────────────────────────────────────────

  /**
   * Validates a discard combination.
   * Allowed: single card, pair (2 same rank), run (3+ consecutive same suit),
   * or set (3-4 same rank).
   */
  static validateDiscard(hand: Card[], cardIds: string[]): { valid: boolean; error?: string } {
    if (cardIds.length === 0) {
      return { valid: false, error: 'Must select at least one card' };
    }

    // Verify all cardIds exist in hand
    const selectedCards: Card[] = [];
    for (const id of cardIds) {
      const card = hand.find((c) => c.cardId === id);
      if (!card) {
        return { valid: false, error: `Card ${id} is not in your hand` };
      }
      selectedCards.push(card);
    }

    // Single card — always valid
    if (selectedCards.length === 1) {
      return { valid: true };
    }

    // Pair — 2 cards of same rank
    if (selectedCards.length === 2) {
      if (selectedCards[0]!.rank === selectedCards[1]!.rank) {
        return { valid: true };
      }
      return { valid: false, error: 'A pair must be two cards of the same rank' };
    }

    // Try set (3-4 same rank)
    if (selectedCards.length >= 3 && selectedCards.length <= 4) {
      const allSameRank = selectedCards.every((c) => c.rank === selectedCards[0]!.rank);
      if (allSameRank) {
        return { valid: true };
      }
    }

    // Try run (3+ consecutive same suit, no jokers in run)
    if (selectedCards.length >= 3) {
      const hasJoker = selectedCards.some((c) => c.suit === Suit.JOKER);
      if (hasJoker) {
        return { valid: false, error: 'Jokers cannot be part of a run' };
      }

      const allSameSuit = selectedCards.every((c) => c.suit === selectedCards[0]!.suit);
      if (!allSameSuit) {
        return { valid: false, error: 'A run must be all the same suit' };
      }

      // Sort by value and check consecutiveness
      const sorted = [...selectedCards].sort((a, b) => a.value - b.value);
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i]!.value - sorted[i - 1]!.value !== 1) {
          return { valid: false, error: 'A run must be consecutive cards' };
        }
      }
      return { valid: true };
    }

    return { valid: false, error: 'Invalid card combination' };
  }

  // ── Drawable Discard Cards ─────────────────────────────────────────────

  /**
   * Determines which cards from the last discard group can be drawn.
   * - Single discard: only the top card
   * - Pair: both cards
   * - Run: all cards in the run (must draw from the top)
   * - Set: all cards in the set
   */
  static getDrawableDiscardCardIds(lastDiscardGroup: Card[]): string[] {
    if (lastDiscardGroup.length === 0) return [];

    // For a run: must be consecutive same suit, drawable from top
    // For a set: all same rank, any can be drawn
    // For a pair: both can be drawn
    // For a single: only the one card

    if (lastDiscardGroup.length === 1) {
      return [lastDiscardGroup[0]!.cardId];
    }

    // Check if it's a set (all same rank)
    const allSameRank = lastDiscardGroup.every((c) => c.rank === lastDiscardGroup[0]!.rank);
    if (allSameRank) {
      return lastDiscardGroup.map((c) => c.cardId);
    }

    // It's a run or pair — all cards are drawable
    return lastDiscardGroup.map((c) => c.cardId);
  }

  // ── Allowed Actions ───────────────────────────────────────────────────

  static getAllowedActions(state: GameState, playerId: string): string[] {
    const player = state.players.find((p) => p.uid === playerId);
    if (!player) return [];

    // Not this player's turn
    if (state.players[state.currentPlayerIndex]?.uid !== playerId) {
      return [];
    }

    const actions: string[] = ['DISCARD'];

    // Yaniv is allowed if hand value ≤ threshold
    if (this.canDeclareYaniv(player.hand, state.rules.yanivMaximumHandValue)) {
      actions.push('DECLARE_YANIV');
    }

    return actions;
  }

  static canDeclareYaniv(hand: Card[], threshold: number): boolean {
    return this.calculateHandValue(hand) <= threshold;
  }

  // ── Assaf Check ───────────────────────────────────────────────────────

  /**
   * Checks if another player has equal or lower hand value than the declarer.
   * Returns the assaf player (the one who triggers Assaf) if triggered.
   */
  static checkAssaf(
    declarerUid: string,
    players: PlayerGameState[],
  ): { assafTriggered: boolean; assafPlayerUid?: string } {
    const declarer = players.find((p) => p.uid === declarerUid);
    if (!declarer) return { assafTriggered: false };

    const declarerValue = this.calculateHandValue(declarer.hand);

    for (const p of players) {
      if (p.uid === declarerUid) continue;
      const pValue = this.calculateHandValue(p.hand);
      if (pValue <= declarerValue) {
        return { assafTriggered: true, assafPlayerUid: p.uid };
      }
    }

    return { assafTriggered: false };
  }

  // ── Round Scoring ─────────────────────────────────────────────────────

  static calculateRoundScores(
    state: GameState,
    declarerUid: string,
    resultType: ResultType,
  ): { scoreChanges: Array<{ playerId: string; previousScore: number; roundPoints: number; newScore: number }>; winnerUid: string } {
    const changes: Array<{ playerId: string; previousScore: number; roundPoints: number; newScore: number }> = [];

    if (resultType === ResultType.YANIV_SUCCESS) {
      // Winner is the declarer (lowest hand)
      for (const p of state.players) {
        const handValue = this.calculateHandValue(p.hand);
        const roundPoints = p.uid === declarerUid ? 0 : handValue;
        const newScore = p.score + roundPoints;
        changes.push({ playerId: p.uid, previousScore: p.score, roundPoints, newScore });
      }
      return { scoreChanges: changes, winnerUid: declarerUid };
    }

    if (resultType === ResultType.ASSAF) {
      // Declarer gets assafPenalty, other players get their hand values
      for (const p of state.players) {
        const handValue = this.calculateHandValue(p.hand);
        const roundPoints = p.uid === declarerUid ? state.rules.assafPenalty + handValue : handValue;
        const newScore = p.score + roundPoints;
        changes.push({ playerId: p.uid, previousScore: p.score, roundPoints, newScore });
      }
      // Winner is the player with lowest hand (not the declarer)
      const sorted = [...state.players].sort(
        (a, b) => this.calculateHandValue(a.hand) - this.calculateHandValue(b.hand),
      );
      const winner = sorted.find((p) => p.uid !== declarerUid) ?? sorted[0]!;
      return { scoreChanges: changes, winnerUid: winner.uid };
    }

    if (resultType === ResultType.PLAYER_FORFEIT) {
      // Forfeited player gets max penalty, others get 0
      for (const p of state.players) {
        const roundPoints = p.uid === declarerUid ? state.rules.assafPenalty : 0;
        const newScore = p.score + roundPoints;
        changes.push({ playerId: p.uid, previousScore: p.score, roundPoints, newScore });
      }
      return { scoreChanges: changes, winnerUid: declarerUid };
    }

    // ROUND_CANCELLED — no score changes
    for (const p of state.players) {
      changes.push({ playerId: p.uid, previousScore: p.score, roundPoints: 0, newScore: p.score });
    }
    return { scoreChanges: changes, winnerUid: '' };
  }

  // ── Game End Check ────────────────────────────────────────────────────

  static isGameOver(players: PlayerGameState[], scoreLimit: number): boolean {
    return players.some((p) => p.score >= scoreLimit);
  }

  static getWinner(players: PlayerGameState[]): PlayerGameState {
    return [...players].sort((a, b) => a.score - b.score)[0]!;
  }

  // ── Turn Management ───────────────────────────────────────────────────

  static moveToNextTurn(state: GameState): void {
    state.currentPlayerIndex =
      (state.currentPlayerIndex + 1) % state.players.length;
    state.turnNumber++;

    if (state.rules.turnDurationSeconds > 0) {
      state.turnDeadline = new Date(
        Date.now() + state.rules.turnDurationSeconds * 1000,
      );
    } else {
      state.turnDeadline = null;
    }
  }

  static getCurrentPlayer(state: GameState): PlayerGameState | undefined {
    return state.players[state.currentPlayerIndex];
  }

  // ── Draw from Deck ────────────────────────────────────────────────────

  static drawFromDeck(state: GameState): Card | null {
    if (state.table.deck.length === 0) return null;
    return state.table.deck.pop()!;
  }

  // ── Draw from Discard ─────────────────────────────────────────────────

  static drawFromDiscard(state: GameState, cardId: string): Card | null {
    const idx = state.table.discardPile.findIndex((c) => c.cardId === cardId);
    if (idx === -1) return null;

    // Only drawable cards from last discard group
    if (!state.table.drawableDiscardCardIds.includes(cardId)) return null;

    // For a run: must draw from the top (last card in pile)
    if (state.table.lastDiscardGroup.length > 1) {
      const lastDiscardId = state.table.discardPile[state.table.discardPile.length - 1]!.cardId;
      if (!state.table.drawableDiscardCardIds.includes(lastDiscardId)) {
        return null;
      }
    }

    return state.table.discardPile.splice(idx, 1)[0]!;
  }

  // ── Reveal Hands (for round end) ──────────────────────────────────────

  static revealHands(
    players: PlayerGameState[],
  ): Array<{ playerId: string; cards: Card[]; handValue: number }> {
    return players.map((p) => ({
      playerId: p.uid,
      cards: [...p.hand],
      handValue: this.calculateHandValue(p.hand),
    }));
  }
}
