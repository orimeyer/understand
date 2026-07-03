import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';

export class CreateLobbyDto {
  @ApiProperty({ example: 4, minimum: 2, maximum: 10 })
  @IsInt()
  @Min(2)
  @Max(10)
  maxPlayers!: number;
}
