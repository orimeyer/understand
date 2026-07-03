import { Body, Controller, Get, NotFoundException, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, type AuthenticatedUser } from '../common';

import { UpdateFullNameDto } from './dto/update-full-name.dto';
import { PersonalData, PublicUser, UsersService } from './users.service';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me/data')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Return all personal data for the authenticated user.' })
  @ApiOkResponse({ type: Object })
  async getPersonalData(@CurrentUser() user: AuthenticatedUser): Promise<PersonalData> {
    const data = await this.users.getPersonalData(user.uid);
    if (!data) {
      throw new NotFoundException('User not found');
    }
    return data;
  }

  @Patch('me/name')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update the authenticated user full name.' })
  @ApiOkResponse({ type: Object })
  async updateFullName(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateFullNameDto,
  ): Promise<PublicUser> {
    const updated = await this.users.updateProfile(user.uid, { name: body.fullName });
    if (!updated) {
      throw new NotFoundException('User not found');
    }
    return UsersService.toPublic(updated);
  }
}
