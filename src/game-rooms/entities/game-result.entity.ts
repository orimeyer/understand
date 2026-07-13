import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

// ── Round Result ─────────────────────────────────────────────────────────────

export type RoundResultDocument = HydratedDocument<RoundResult>;

@Schema({ _id: false })
export class RevealedHandCard {
  @Prop({ required: true })
  cardId!: string;

  @Prop({ required: true })
  suit!: string;

  @Prop({ required: true })
  rank!: string;

  @Prop({ required: true })
  value!: number;
}

export const RevealedHandCardSchema = SchemaFactory.createForClass(RevealedHandCard);

@Schema({ _id: false })
export class RevealedHand {
  @Prop({ required: true })
  playerId!: string;

  @Prop({ type: [RevealedHandCardSchema], default: [] })
  cards!: RevealedHandCard[];

  @Prop({ required: true })
  handValue!: number;
}

export const RevealedHandSchema = SchemaFactory.createForClass(RevealedHand);

@Schema({ _id: false })
export class ScoreChangeRecord {
  @Prop({ required: true })
  playerId!: string;

  @Prop({ required: true })
  previousScore!: number;

  @Prop({ required: true })
  roundPoints!: number;

  @Prop({ required: true })
  newScore!: number;
}

export const ScoreChangeRecordSchema = SchemaFactory.createForClass(ScoreChangeRecord);

@Schema({ timestamps: true, collection: 'round_results' })
export class RoundResult {
  @Prop({ required: true, index: true })
  gameId!: string;

  @Prop({ required: true })
  roomId!: string;

  @Prop({ required: true })
  roundNumber!: number;

  @Prop({ required: true })
  declarerPlayerId!: string;

  @Prop({ required: true })
  winnerPlayerId!: string;

  @Prop({ enum: ['YANIV_SUCCESS', 'ASSAF', 'PLAYER_FORFEIT', 'ROUND_CANCELLED'], required: true })
  resultType!: string;

  @Prop({ type: [RevealedHandSchema], default: [] })
  revealedHands!: RevealedHand[];

  @Prop({ type: [ScoreChangeRecordSchema], default: [] })
  scoreChanges!: ScoreChangeRecord[];

  @Prop({ type: Date, default: null })
  nextRoundStartsAt!: Date | null;
}

export const RoundResultSchema = SchemaFactory.createForClass(RoundResult);

// ── Game Final Result ────────────────────────────────────────────────────────

export type GameFinalResultDocument = HydratedDocument<GameFinalResult>;

@Schema({ _id: false })
export class FinalStanding {
  @Prop({ required: true })
  position!: number;

  @Prop({ required: true })
  playerId!: string;

  @Prop({ required: true })
  displayName!: string;

  @Prop({ required: true })
  score!: number;

  @Prop({ required: true })
  coinsChange!: number;
}

export const FinalStandingSchema = SchemaFactory.createForClass(FinalStanding);

@Schema({ timestamps: true, collection: 'game_final_results' })
export class GameFinalResult {
  @Prop({ required: true, index: true })
  gameId!: string;

  @Prop({ required: true })
  roomId!: string;

  @Prop({ required: true })
  winnerPlayerId!: string;

  @Prop({ type: [FinalStandingSchema], default: [] })
  finalStandings!: FinalStanding[];

  @Prop({ required: true, min: 0 })
  potAwarded!: number;

  @Prop({ required: true })
  finishedAt!: Date;
}

export const GameFinalResultSchema = SchemaFactory.createForClass(GameFinalResult);
