import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators.js';

const API_VERSION = '1.0.0';

@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check(): { status: 'ok'; version: string } {
    return { status: 'ok', version: API_VERSION };
  }
}
