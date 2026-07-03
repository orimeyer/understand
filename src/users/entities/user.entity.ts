import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type UserDocument = HydratedDocument<User, { createdAt: Date; updatedAt: Date }>;

@Schema({ timestamps: true, collection: 'users' })
export class User {
  @Prop({ required: true, unique: true, index: true })
  uid!: string;

  @Prop({ type: String, default: null })
  email!: string | null;

  @Prop({ required: true })
  name!: string;

  @Prop({ type: String, default: null })
  phone!: string | null;

  @Prop({ type: String, default: null })
  avatarUrl!: string | null;

  @Prop({ default: 'google.com' })
  provider!: string;

  @Prop({ type: Number, default: 0 })
  credit!: number;

  @Prop({ type: Number, default: 0 })
  winningGames!: number;

  @Prop({ type: Date, default: null })
  lastLogin!: Date | null;
}

export const UserSchema = SchemaFactory.createForClass(User);
