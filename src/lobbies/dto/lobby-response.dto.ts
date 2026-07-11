import { ApiProperty } from '@nestjs/swagger';

export class LobbyPlayerResponseDto {
  @ApiProperty()
  uid!: string;

  @ApiProperty()
  joinedAt!: string;
}

export class LobbyResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  hostUid!: string;

  @ApiProperty()
  maxPlayers!: number;

  @ApiProperty()
  status!: string;

  @ApiProperty({ type: [LobbyPlayerResponseDto] })
  players!: LobbyPlayerResponseDto[];

  @ApiProperty()
  createdAt!: string;
}
