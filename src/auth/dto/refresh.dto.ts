import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class RefreshDto {
  @ApiProperty({
    description: 'Opaque refresh token previously returned by /auth/google or /auth/refresh.',
  })
  @IsString()
  @MinLength(20)
  refreshToken!: string;
}
