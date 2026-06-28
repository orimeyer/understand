import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { User, UserDocument } from './entities/user.entity';

export interface GoogleProfile {
  sub: string;
  email: string | null;
  name: string;
  picture: string | null;
}

export interface PublicUser {
  id: string;
  email: string | null;
  name: string;
  phone: string | null;
  avatarUrl: string | null;
}

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private readonly users: Model<UserDocument>) {}

  async findOrCreateFromGoogleProfile(profile: GoogleProfile): Promise<UserDocument> {
    const existing = await this.users.findOne({ uid: profile.sub }).exec();

    if (existing) {
      existing.name = profile.name;
      existing.avatarUrl = profile.picture;
      if (profile.email) existing.email = profile.email;
      return existing.save();
    }

    return this.users.create({
      uid: profile.sub,
      email: profile.email,
      name: profile.name,
      avatarUrl: profile.picture,
      provider: 'google.com',
    });
  }

  async findById(uid: string): Promise<UserDocument | null> {
    return this.users.findOne({ uid }).exec();
  }

  async updateProfile(uid: string, patch: { name?: string; phone?: string }): Promise<UserDocument | null> {
    return this.users.findOneAndUpdate({ uid }, { $set: patch }, { new: true }).exec();
  }

  static toPublic(user: User | UserDocument): PublicUser {
    return {
      id: user.uid,
      email: user.email,
      name: user.name,
      phone: user.phone ?? null,
      avatarUrl: user.avatarUrl,
    };
  }
}
