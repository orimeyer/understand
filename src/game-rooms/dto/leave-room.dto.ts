import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString } from 'class-validator';

export class LeaveRoomDto {
  @ApiProperty({ example: 'USER_LEFT', enum: ['USER_LEFT', 'TIMEOUT', 'DISCONNECTED'] })
  @IsString()
  @IsIn(['USER_LEFT', 'TIMEOUT', 'DISCONNECTED'])
  reason!: string;
}
