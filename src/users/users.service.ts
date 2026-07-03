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

export interface PersonalData {
  id: string;
  fullName: string;
  email: string | null;
  credit: number;
  winningGames: number;
  createdAt: Date;
  lastLogin: Date | null;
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

  async updateProfile(
    uid: string,
    patch: { name?: string; phone?: string },
  ): Promise<UserDocument | null> {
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

  static toPersonalData(user: User | UserDocument): PersonalData {
    const doc = user as UserDocument;
    return {
      id: user.uid,
      fullName: user.name,
      email: user.email,
      credit: user.credit ?? 0,
      winningGames: user.winningGames ?? 0,
      createdAt: doc.createdAt ?? new Date(),
      lastLogin: user.lastLogin ?? null,
    };
  }

  async getPersonalData(uid: string): Promise<PersonalData | null> {
    const user = await this.users.findOne({ uid }).exec();
    if (!user) return null;
    return UsersService.toPersonalData(user);
  }

  async updateLastLogin(uid: string): Promise<void> {
    await this.users.updateOne({ uid }, { $set: { lastLogin: new Date() } }).exec();
  }
}
