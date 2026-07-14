import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';

import { CurrentUser, type AuthenticatedUser } from '../common';

import { LeaveRoomDto } from './dto/leave-room.dto';
import { GameRoomsService } from './game-rooms.service';

@ApiTags('game-rooms')
@Controller('game-rooms')
export class GameRoomsController {
  constructor(private readonly gameRoomsService: GameRoomsService) {}

  @Get(':roomId')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get active game room metadata including WebSocket URL.' })
  @ApiOkResponse({ description: 'Room metadata with WebSocket connection info.' })
  async getRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('roomId') roomId: string,
    @Req() req: Request,
  ) {
    const proto = req.headers['x-forwarded-proto'] ?? 'https';
    const host = req.headers['x-forwarded-host'] ?? req.hostname;
    const wsProtocol = proto === 'https' ? 'wss' : 'ws';
    const webSocketUrl = `${wsProtocol}://${host}/ws`;
    return this.gameRoomsService.getRoom(roomId, user.uid, webSocketUrl);
  }

  @Get(':roomId/snapshot')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get the full player-specific game snapshot.' })
  @ApiOkResponse({ description: 'Player-specific game state with private hand.' })
  async getSnapshot(
    @CurrentUser() user: AuthenticatedUser,
    @Param('roomId') roomId: string,
  ) {
    return this.gameRoomsService.getSnapshot(roomId, user.uid);
  }

  @Post(':roomId/leave')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Leave a game room.' })
  @ApiOkResponse({ description: 'Leave status confirmation.' })
  async leaveRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('roomId') roomId: string,
    @Body() body: LeaveRoomDto,
  ) {
    return this.gameRoomsService.leaveRoom(roomId, user.uid, body.reason);
  }
}

@ApiTags('games')
@Controller('games')
export class GamesController {
  constructor(private readonly gameRoomsService: GameRoomsService) {}

  @Get(':gameId/result')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get the final result of a completed game.' })
  @ApiOkResponse({ description: 'Game result with standings and coin changes.' })
  async getGameResult(@Param('gameId') gameId: string) {
    return this.gameRoomsService.getGameResult(gameId);
  }
}
