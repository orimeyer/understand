import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type UserDocument = HydratedDocument<User>;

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
}

export const UserSchema = SchemaFactory.createForClass(User);
