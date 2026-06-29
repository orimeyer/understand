import { ApiProperty } from '@nestjs/swagger';

export class PublicUserDto {
  @ApiProperty() id!: string;
  @ApiProperty({ nullable: true, type: String }) email!: string | null;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String }) phone!: string | null;
  @ApiProperty({ nullable: true, type: String }) avatarUrl!: string | null;
}

export class AuthResponseDto {
  @ApiProperty({ description: 'Short-lived JWT bearer token.' })
  accessToken!: string;

  @ApiProperty({ description: 'Opaque refresh token; rotate via /auth/refresh.' })
  refreshToken!: string;

  @ApiProperty({ description: 'Lifetime of the access token in seconds.', example: 900 })
  expiresIn!: number;

  @ApiProperty({ type: PublicUserDto })
  user!: PublicUserDto;
}

export class MeResponseDto {
  @ApiProperty({ type: PublicUserDto })
  user!: PublicUserDto;
}
