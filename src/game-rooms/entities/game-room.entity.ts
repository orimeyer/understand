import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type GameRoomDocument = HydratedDocument<GameRoom, { createdAt: Date; updatedAt: Date }>;

@Schema({ _id: false })
export class GameRoomPlayer {
  @Prop({ required: true })
  uid!: string;

  @Prop({ required: true })
  displayName!: string;

  @Prop({ type: String, default: null })
  avatarUrl!: string | null;

  @Prop({ required: true, min: 0 })
  seat!: number;
}

export const GameRoomPlayerSchema = SchemaFactory.createForClass(GameRoomPlayer);

@Schema({ _id: false })
export class GameRoomSettings {
  @Prop({ default: 30 })
  turnDurationSeconds!: number;

  @Prop({ default: 7 })
  yanivMaximumHandValue!: number;

  @Prop({ default: 200 })
  scoreLimit!: number;

  @Prop({ default: true })
  allowJoker!: boolean;

  @Prop({ default: 30 })
  assafPenalty!: number;
}

export const GameRoomSettingsSchema = SchemaFactory.createForClass(GameRoomSettings);

@Schema({ timestamps: true, collection: 'game_rooms' })
export class GameRoom {
  @Prop({ required: true, unique: true, index: true })
  roomId!: string;

  @Prop({ required: true, index: true })
  gameId!: string;

  @Prop({ required: true })
  hostUid!: string;

  @Prop({ required: true, min: 0 })
  stake!: number;

  @Prop({ required: true, min: 0 })
  pot!: number;

  @Prop({ required: true, min: 2, max: 5 })
  maxPlayers!: number;

  @Prop({ enum: ['WAITING', 'IN_PROGRESS', 'FINISHED'], default: 'WAITING' })
  status!: string;

  @Prop({ type: [GameRoomPlayerSchema], default: [] })
  players!: GameRoomPlayer[];

  @Prop({ default: 0 })
  currentRound!: number;

  @Prop({ default: 0 })
  version!: number;

  @Prop({ type: GameRoomSettingsSchema, default: () => ({}) })
  settings!: GameRoomSettings;
}

export const GameRoomSchema = SchemaFactory.createForClass(GameRoom);
