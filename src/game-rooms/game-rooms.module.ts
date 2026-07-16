import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { type AppConfig } from '../config/configuration';
import { AuthModule } from '../auth/auth.module';

import { GameFinalResult, GameFinalResultSchema, RoundResult, RoundResultSchema } from './entities/game-result.entity';
import { GameRoom, GameRoomSchema } from './entities/game-room.entity';
import { GameRoomsController, GamesController } from './game-rooms.controller';
import { GameRoomsService } from './game-rooms.service';
import { GameStateManagerService } from './engine/game-state-manager.service';
import { ConnectionManagerService } from './websocket/connection-manager.service';
import { GameGateway } from './websocket/game.gateway';
import { WsAuthGuard } from './websocket/ws-auth.guard';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameRoom.name, schema: GameRoomSchema },
      { name: RoundResult.name, schema: RoundResultSchema },
      { name: GameFinalResult.name, schema: GameFinalResultSchema },
    ]),
    AuthModule,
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
  controllers: [GameRoomsController, GamesController],
  providers: [
    GameRoomsService,
    GameStateManagerService,
    ConnectionManagerService,
    WsAuthGuard,
    GameGateway,
  ],
  exports: [GameStateManagerService, GameRoomsService],
})
export class GameRoomsModule {}
