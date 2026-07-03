import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { Lobby, LobbySchema } from './entities/lobby.entity';
import { LobbiesController } from './lobbies.controller';
import { LobbiesService } from './lobbies.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Lobby.name, schema: LobbySchema }])],
  controllers: [LobbiesController],
  providers: [LobbiesService],
  exports: [LobbiesService],
})
export class LobbiesModule {}
