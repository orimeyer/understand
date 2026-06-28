import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { PassportModule } from '@nestjs/passport';

import { type AppConfig } from '../config/configuration';
import { UsersModule } from '../users/users.module';

import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { RefreshToken, RefreshTokenSchema } from './entities/refresh-token.entity';
import { GOOGLE_VERIFIER, GoogleOAuth2Verifier } from './google-verifier';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    UsersModule,
    PassportModule,
    MongooseModule.forFeature([{ name: RefreshToken.name, schema: RefreshTokenSchema }]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig>) => ({
        secret: config.get('jwt.accessSecret', { infer: true }) as string,
        signOptions: {
          expiresIn: config.get('jwt.accessTtlSeconds', { infer: true }) as number,
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    JwtStrategy,
    {
      provide: GOOGLE_VERIFIER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig>) =>
        new GoogleOAuth2Verifier(config.get('google.clientIds', { infer: true }) as string[]),
    },
  ],
  exports: [AuthService],
})
export class AuthModule {}
