import { Controller, Get, HttpCode, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiExcludeController } from '@nestjs/swagger';
import { Connection } from 'mongoose';

import { Public } from './common';

@Controller()
@ApiExcludeController()
export class AppController {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  @Public()
  @Get('health')
  @HttpCode(HttpStatus.OK)
  health() {
    return {
      status: 'ok',
      version: process.env.GIT_SHA ?? 'local',
      uptime: process.uptime(),
    };
  }

  @Public()
  @Get('ready')
  async ready() {
    try {
      if (this.connection.readyState !== 1) {
        throw new Error('Not connected');
      }
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException({
        code: 'service_unavailable',
        message: 'Database not reachable',
      });
    }
  }
}
