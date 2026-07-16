import { Card, Rank, Suit, GameState, GamePhase, GameStatus, ConnectionStatus, DEFAULT_RULES } from './game-state.types';
import { YanivEngine } from './yaniv-engine';

function makeCard(id: number, suit: Suit, rank: Rank, value: number): Card {
  return { cardId: `card-${String(id)}`, suit, rank, value };
}

function makeGameState(overrides: Partial<GameState> = {}): GameState {
  const players = overrides.players ?? [
    { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0, hand: [], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: true, isConnected: true },
    { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1, hand: [], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: false, isConnected: true },
  ];

  return {
    gameId: 'game-1',
    roomId: 'room-1',
    version: 1,
    status: GameStatus.IN_PROGRESS,
    phase: GamePhase.WAITING_FOR_DISCARD,
    roundNumber: 1,
    turnNumber: 1,
    currentPlayerIndex: 0,
    turnDeadline: null,
    players,
    table: {
      deck: [],
      discardPile: [],
      lastDiscardGroup: [],
      drawableDiscardCardIds: [],
    },
    rules: DEFAULT_RULES,
    pendingCommands: new Map(),
    recentRequestIds: new Map(),
    ...overrides,
  };
}

describe('YanivEngine', () => {
  // ── Deck ──────────────────────────────────────────────────────────────

  describe('createDeck', () => {
    it('should create 52 cards without jokers', () => {
      const deck = YanivEngine.createDeck(false);
      expect(deck).toHaveLength(52);
    });

    it('should create 54 cards with jokers', () => {
      const deck = YanivEngine.createDeck(true);
      expect(deck).toHaveLength(54);
      const jokers = deck.filter((c) => c.suit === Suit.JOKER);
      expect(jokers).toHaveLength(2);
    });

    it('should assign correct values', () => {
      const deck = YanivEngine.createDeck(false);
      const ace = deck.find((c) => c.rank === Rank.ACE && c.suit === Suit.HEARTS);
      expect(ace?.value).toBe(1);
      const king = deck.find((c) => c.rank === Rank.KING && c.suit === Suit.SPADES);
      expect(king?.value).toBe(10);
      const ten = deck.find((c) => c.rank === Rank.TEN && c.suit === Suit.CLUBS);
      expect(ten?.value).toBe(10);
    });

    it('should have unique cardIds', () => {
      const deck = YanivEngine.createDeck(true);
      const ids = deck.map((c) => c.cardId);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });

  describe('shuffleDeck', () => {
    it('should return the same number of cards', () => {
      const deck = YanivEngine.createDeck(false);
      const shuffled = YanivEngine.shuffleDeck(deck);
      expect(shuffled).toHaveLength(deck.length);
    });

    it('should contain the same cards', () => {
      const deck = YanivEngine.createDeck(false);
      const shuffled = YanivEngine.shuffleDeck(deck);
      const sortedOriginal = deck.map((c) => c.cardId).sort();
      const sortedShuffled = shuffled.map((c) => c.cardId).sort();
      expect(sortedShuffled).toEqual(sortedOriginal);
    });
  });

  describe('dealCards', () => {
    it('should deal correct number of cards per player', () => {
      const deck = YanivEngine.createDeck(false);
      const { hands, remaining } = YanivEngine.dealCards(deck, 3, 5);
      expect(hands).toHaveLength(3);
      expect(hands[0]).toHaveLength(5);
      expect(hands[1]).toHaveLength(5);
      expect(hands[2]).toHaveLength(5);
      expect(remaining).toHaveLength(52 - 15);
    });
  });

  // ── Hand Value ────────────────────────────────────────────────────────

  describe('calculateHandValue', () => {
    it('should sum card values', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.THREE, 3),
        makeCard(2, Suit.DIAMONDS, Rank.FOUR, 4),
      ];
      expect(YanivEngine.calculateHandValue(hand)).toBe(7);
    });

    it('should handle jokers as 0', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.THREE, 3),
        makeCard(53, Suit.JOKER, Rank.JOKER, 0),
      ];
      expect(YanivEngine.calculateHandValue(hand)).toBe(3);
    });

    it('should return 0 for empty hand', () => {
      expect(YanivEngine.calculateHandValue([])).toBe(0);
    });
  });

  // ── Discard Validation ────────────────────────────────────────────────

  describe('validateDiscard', () => {
    it('should reject empty selection', () => {
      const hand = [makeCard(1, Suit.HEARTS, Rank.THREE, 3)];
      const result = YanivEngine.validateDiscard(hand, []);
      expect(result.valid).toBe(false);
    });

    it('should accept a single card', () => {
      const hand = [makeCard(1, Suit.HEARTS, Rank.THREE, 3)];
      const result = YanivEngine.validateDiscard(hand, ['card-1']);
      expect(result.valid).toBe(true);
    });

    it('should reject card not in hand', () => {
      const hand = [makeCard(1, Suit.HEARTS, Rank.THREE, 3)];
      const result = YanivEngine.validateDiscard(hand, ['card-99']);
      expect(result.valid).toBe(false);
    });

    it('should accept a pair of same rank', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.CLUBS, Rank.SEVEN, 7),
      ];
      const result = YanivEngine.validateDiscard(hand, ['card-1', 'card-2']);
      expect(result.valid).toBe(true);
    });

    it('should reject pair of different ranks', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.CLUBS, Rank.EIGHT, 8),
      ];
      const result = YanivEngine.validateDiscard(hand, ['card-1', 'card-2']);
      expect(result.valid).toBe(false);
    });

    it('should accept a run of 3 consecutive same suit', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.HEARTS, Rank.EIGHT, 8),
        makeCard(3, Suit.HEARTS, Rank.NINE, 9),
      ];
      const result = YanivEngine.validateDiscard(hand, ['card-1', 'card-2', 'card-3']);
      expect(result.valid).toBe(true);
    });

    it('should reject non-consecutive run', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.HEARTS, Rank.NINE, 9),
        makeCard(3, Suit.HEARTS, Rank.TEN, 10),
      ];
      const result = YanivEngine.validateDiscard(hand, ['card-1', 'card-2', 'card-3']);
      expect(result.valid).toBe(false);
    });

    it('should reject run of different suits', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.CLUBS, Rank.EIGHT, 8),
        makeCard(3, Suit.DIAMONDS, Rank.NINE, 9),
      ];
      const result = YanivEngine.validateDiscard(hand, ['card-1', 'card-2', 'card-3']);
      expect(result.valid).toBe(false);
    });

    it('should accept a set of 3 same rank', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.CLUBS, Rank.SEVEN, 7),
        makeCard(3, Suit.DIAMONDS, Rank.SEVEN, 7),
      ];
      const result = YanivEngine.validateDiscard(hand, ['card-1', 'card-2', 'card-3']);
      expect(result.valid).toBe(true);
    });

    it('should accept a set of 4 same rank', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.CLUBS, Rank.SEVEN, 7),
        makeCard(3, Suit.DIAMONDS, Rank.SEVEN, 7),
        makeCard(4, Suit.SPADES, Rank.SEVEN, 7),
      ];
      const result = YanivEngine.validateDiscard(hand, ['card-1', 'card-2', 'card-3', 'card-4']);
      expect(result.valid).toBe(true);
    });

    it('should reject run with joker', () => {
      const hand = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.HEARTS, Rank.EIGHT, 8),
        makeCard(53, Suit.JOKER, Rank.JOKER, 0),
      ];
      const result = YanivEngine.validateDiscard(hand, ['card-1', 'card-2', 'card-53']);
      expect(result.valid).toBe(false);
    });
  });

  // ── Allowed Actions ───────────────────────────────────────────────────

  describe('getAllowedActions', () => {
    it('should return empty for non-current player', () => {
      const state = makeGameState({
        currentPlayerIndex: 0,
        players: [
          { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0, hand: [makeCard(1, Suit.HEARTS, Rank.ACE, 1)], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: true, isConnected: true },
          { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1, hand: [], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: false, isConnected: true },
        ],
      });
      expect(YanivEngine.getAllowedActions(state, 'p2')).toEqual([]);
    });

    it('should return DISCARD for current player', () => {
      const state = makeGameState({
        currentPlayerIndex: 0,
        players: [
          { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0, hand: [makeCard(1, Suit.HEARTS, Rank.ACE, 1)], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: true, isConnected: true },
          { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1, hand: [], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: false, isConnected: true },
        ],
      });
      expect(YanivEngine.getAllowedActions(state, 'p1')).toContain('DISCARD');
    });

    it('should include DECLARE_YANIV when hand value ≤ threshold', () => {
      const state = makeGameState({
        currentPlayerIndex: 0,
        players: [
          { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0, hand: [makeCard(1, Suit.HEARTS, Rank.ACE, 1), makeCard(2, Suit.CLUBS, Rank.ACE, 1)], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: true, isConnected: true },
          { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1, hand: [], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: false, isConnected: true },
        ],
      });
      const actions = YanivEngine.getAllowedActions(state, 'p1');
      expect(actions).toContain('DECLARE_YANIV');
    });

    it('should not include DECLARE_YANIV when hand value > threshold', () => {
      const state = makeGameState({
        currentPlayerIndex: 0,
        players: [
          { uid: 'p1', displayName: 'A', avatarUrl: null, seat: 0, hand: [makeCard(1, Suit.HEARTS, Rank.KING, 10), makeCard(2, Suit.CLUBS, Rank.KING, 10)], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: true, isConnected: true },
          { uid: 'p2', displayName: 'B', avatarUrl: null, seat: 1, hand: [], score: 0, connectionStatus: ConnectionStatus.CONNECTED, isHost: false, isConnected: true },
        ],
      });
      const actions = YanivEngine.getAllowedActions(state, 'p1');
      expect(actions).not.toContain('DECLARE_YANIV');
    });
  });

  // ── Yaniv / Assaf ─────────────────────────────────────────────────────

  describe('canDeclareYaniv', () => {
    it('should allow when hand value ≤ threshold', () => {
      expect(YanivEngine.canDeclareYaniv([makeCard(1, Suit.HEARTS, Rank.ACE, 1)], 7)).toBe(true);
    });

    it('should not allow when hand value > threshold', () => {
      expect(YanivEngine.canDeclareYaniv([makeCard(1, Suit.HEARTS, Rank.KING, 10)], 7)).toBe(false);
    });
  });

  describe('checkAssaf', () => {
    it('should not trigger when declarer has lowest hand', () => {
      const players = [
        { uid: 'p1', hand: [makeCard(1, Suit.HEARTS, Rank.ACE, 1)], score: 0 },
        { uid: 'p2', hand: [makeCard(2, Suit.CLUBS, Rank.KING, 10)], score: 0 },
      ] as any;
      const result = YanivEngine.checkAssaf('p1', players);
      expect(result.assafTriggered).toBe(false);
    });

    it('should trigger when another player has equal or lower hand', () => {
      const players = [
        { uid: 'p1', hand: [makeCard(1, Suit.HEARTS, Rank.THREE, 3)], score: 0 },
        { uid: 'p2', hand: [makeCard(2, Suit.CLUBS, Rank.ACE, 1)], score: 0 },
      ] as any;
      const result = YanivEngine.checkAssaf('p1', players);
      expect(result.assafTriggered).toBe(true);
      expect(result.assafPlayerUid).toBe('p2');
    });

    it('should trigger when another player has equal hand', () => {
      const players = [
        { uid: 'p1', hand: [makeCard(1, Suit.HEARTS, Rank.ACE, 1)], score: 0 },
        { uid: 'p2', hand: [makeCard(2, Suit.CLUBS, Rank.ACE, 1)], score: 0 },
      ] as any;
      const result = YanivEngine.checkAssaf('p1', players);
      expect(result.assafTriggered).toBe(true);
    });
  });

  // ── Scoring ───────────────────────────────────────────────────────────

  describe('calculateRoundScores', () => {
    it('should give 0 points to winner on YANIV_SUCCESS', () => {
      const state = makeGameState({
        players: [
          { uid: 'p1', hand: [makeCard(1, Suit.HEARTS, Rank.ACE, 1)], score: 10, connectionStatus: ConnectionStatus.CONNECTED, displayName: 'A', avatarUrl: null, seat: 0, isHost: true, isConnected: true },
          { uid: 'p2', hand: [makeCard(2, Suit.CLUBS, Rank.KING, 10)], score: 20, connectionStatus: ConnectionStatus.CONNECTED, displayName: 'B', avatarUrl: null, seat: 1, isHost: false, isConnected: true },
        ],
      });
      const { scoreChanges, winnerUid } = YanivEngine.calculateRoundScores(state, 'p1', 'YANIV_SUCCESS' as any);
      expect(winnerUid).toBe('p1');
      const p1Change = scoreChanges.find((c) => c.playerId === 'p1');
      expect(p1Change?.roundPoints).toBe(0);
      expect(p1Change?.newScore).toBe(10);
      const p2Change = scoreChanges.find((c) => c.playerId === 'p2');
      expect(p2Change?.roundPoints).toBe(10);
      expect(p2Change?.newScore).toBe(30);
    });

    it('should apply assaf penalty on ASSAF', () => {
      const state = makeGameState({
        rules: { ...DEFAULT_RULES, assafPenalty: 30 },
        players: [
          { uid: 'p1', hand: [makeCard(1, Suit.HEARTS, Rank.THREE, 3)], score: 10, connectionStatus: ConnectionStatus.CONNECTED, displayName: 'A', avatarUrl: null, seat: 0, isHost: true, isConnected: true },
          { uid: 'p2', hand: [makeCard(2, Suit.CLUBS, Rank.ACE, 1)], score: 20, connectionStatus: ConnectionStatus.CONNECTED, displayName: 'B', avatarUrl: null, seat: 1, isHost: false, isConnected: true },
        ],
      });
      const { scoreChanges, winnerUid } = YanivEngine.calculateRoundScores(state, 'p1', 'ASSAF' as any);
      expect(winnerUid).toBe('p2');
      const p1Change = scoreChanges.find((c) => c.playerId === 'p1');
      expect(p1Change?.roundPoints).toBe(33); // 30 penalty + 3 hand
    });
  });

  // ── Game End ──────────────────────────────────────────────────────────

  describe('isGameOver', () => {
    it('should return true when a player hits score limit', () => {
      const players = [
        { score: 200 },
        { score: 50 },
      ] as any;
      expect(YanivEngine.isGameOver(players, 200)).toBe(true);
    });

    it('should return false when no player hits score limit', () => {
      const players = [
        { score: 150 },
        { score: 50 },
      ] as any;
      expect(YanivEngine.isGameOver(players, 200)).toBe(false);
    });
  });

  describe('getWinner', () => {
    it('should return player with lowest score', () => {
      const players = [
        { uid: 'p1', score: 50 },
        { uid: 'p2', score: 10 },
        { uid: 'p3', score: 30 },
      ] as any;
      expect(YanivEngine.getWinner(players).uid).toBe('p2');
    });
  });

  // ── Turn Management ───────────────────────────────────────────────────

  describe('moveToNextTurn', () => {
    it('should advance to next player', () => {
      const state = makeGameState({ currentPlayerIndex: 0 });
      YanivEngine.moveToNextTurn(state);
      expect(state.currentPlayerIndex).toBe(1);
    });

    it('should wrap around to first player', () => {
      const state = makeGameState({ currentPlayerIndex: 1 });
      YanivEngine.moveToNextTurn(state);
      expect(state.currentPlayerIndex).toBe(0);
    });

    it('should increment turnNumber', () => {
      const state = makeGameState({ turnNumber: 5 });
      YanivEngine.moveToNextTurn(state);
      expect(state.turnNumber).toBe(6);
    });
  });

  // ── Draw ──────────────────────────────────────────────────────────────

  describe('drawFromDeck', () => {
    it('should pop the last card from the deck', () => {
      const card = makeCard(1, Suit.HEARTS, Rank.ACE, 1);
      const state = makeGameState({ table: { deck: [card], discardPile: [], lastDiscardGroup: [], drawableDiscardCardIds: [] } });
      const drawn = YanivEngine.drawFromDeck(state);
      expect(drawn?.cardId).toBe('card-1');
      expect(state.table.deck).toHaveLength(0);
    });

    it('should return null when deck is empty', () => {
      const state = makeGameState({ table: { deck: [], discardPile: [], lastDiscardGroup: [], drawableDiscardCardIds: [] } });
      expect(YanivEngine.drawFromDeck(state)).toBeNull();
    });
  });

  describe('getDrawableDiscardCardIds', () => {
    it('should return single card id for single discard', () => {
      const card = makeCard(1, Suit.HEARTS, Rank.ACE, 1);
      expect(YanivEngine.getDrawableDiscardCardIds([card])).toEqual(['card-1']);
    });

    it('should return all card ids for pair', () => {
      const cards = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.CLUBS, Rank.SEVEN, 7),
      ];
      expect(YanivEngine.getDrawableDiscardCardIds(cards)).toEqual(['card-1', 'card-2']);
    });

    it('should return all card ids for run', () => {
      const cards = [
        makeCard(1, Suit.HEARTS, Rank.SEVEN, 7),
        makeCard(2, Suit.HEARTS, Rank.EIGHT, 8),
        makeCard(3, Suit.HEARTS, Rank.NINE, 9),
      ];
      expect(YanivEngine.getDrawableDiscardCardIds(cards)).toEqual(['card-1', 'card-2', 'card-3']);
    });

    it('should return empty for empty group', () => {
      expect(YanivEngine.getDrawableDiscardCardIds([])).toEqual([]);
    });
  });
});
