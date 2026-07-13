import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type LobbyDocument = HydratedDocument<Lobby, { createdAt: Date; updatedAt: Date }>;

@Schema({ _id: true })
export class LobbyPlayer {
  @Prop({ required: true })
  uid!: string;

  @Prop({ required: true })
  joinedAt!: Date;
}

export const LobbyPlayerSchema = SchemaFactory.createForClass(LobbyPlayer);

@Schema({ timestamps: true, collection: 'lobbies' })
export class Lobby {
  @Prop({ required: true, index: true })
  hostUid!: string;

  @Prop({ required: true, min: 2, max: 10 })
  maxPlayers!: number;

  @Prop({ enum: ['waiting', 'started', 'in_progress', 'finished'], default: 'waiting' })
  status!: string;

  @Prop({ type: [LobbyPlayerSchema], default: [] })
  players!: LobbyPlayer[];
}

export const LobbySchema = SchemaFactory.createForClass(Lobby);
