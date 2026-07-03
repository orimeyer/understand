import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, type AuthenticatedUser } from '../common';

import { CreateLobbyDto } from './dto/create-lobby.dto';
import { LobbyResponseDto } from './dto/lobby-response.dto';
import { LobbiesService } from './lobbies.service';

@ApiTags('lobbies')
@Controller('lobbies')
export class LobbiesController {
  constructor(private readonly lobbies: LobbiesService) {}

  @Get()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List all waiting lobbies.' })
  @ApiOkResponse({ type: LobbyResponseDto, isArray: true })
  async findAll(): Promise<LobbyResponseDto[]> {
    return this.lobbies.findAll();
  }

  @Post()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a new lobby. The caller becomes the host.' })
  @ApiOkResponse({ type: LobbyResponseDto })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateLobbyDto,
  ): Promise<LobbyResponseDto> {
    return this.lobbies.create(user.uid, body.maxPlayers);
  }

  @Get(':id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get lobby details by ID.' })
  @ApiOkResponse({ type: LobbyResponseDto })
  async findById(@Param('id') id: string): Promise<LobbyResponseDto> {
    return this.lobbies.findById(id);
  }

  @Post(':id/join')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Join an existing lobby.' })
  @ApiOkResponse({ type: LobbyResponseDto })
  async join(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<LobbyResponseDto> {
    return this.lobbies.join(id, user.uid);
  }

  @Post(':id/start')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Start the game. Host only.' })
  @ApiOkResponse({ type: LobbyResponseDto })
  async start(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<LobbyResponseDto> {
    return this.lobbies.start(id, user.uid);
  }
}
