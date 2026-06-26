import { Controller, Get, HttpCode, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { Public } from './common';

@Controller()
@ApiExcludeController()
export class AppController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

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
      await this.dataSource.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      // 503 is the right semantic for readiness — the global filter shapes
      // the envelope.
      throw new ServiceUnavailableException({
        code: 'service_unavailable',
        message: 'Database not reachable',
      });
    }
  }
}
