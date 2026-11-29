import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { Pool } from 'pg';
import { Public } from '../auth/decorators.js';
import { PG_POOL } from '../persistence/persistence.module.js';

const API_VERSION = '1.0.0';
const DATABASE_CHECK_TIMEOUT_MS = 2_000;

interface ReadinessBody {
  status: 'ok' | 'degraded';
  version: string;
  dependencies: Record<string, 'up' | 'down'>;
}

@Controller('health')
export class HealthController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Liveness only: the process is up. Use `/health/ready` for dependency checks. */
  @Public()
  @Get()
  check(): { status: 'ok'; version: string } {
    return { status: 'ok', version: API_VERSION };
  }

  /** Readiness: a database round trip. Reports up/down only, never error text or hosts. */
  @Public()
  @Get('ready')
  async ready(
    @Res({ passthrough: true }) response: { status(code: number): unknown },
  ): Promise<ReadinessBody> {
    const database = await this.databaseUp();
    if (!database) response.status(503);
    return {
      status: database ? 'ok' : 'degraded',
      version: API_VERSION,
      dependencies: { database: database ? 'up' : 'down' },
    };
  }

  private async databaseUp(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), DATABASE_CHECK_TIMEOUT_MS);
      });
      await Promise.race([this.pool.query('SELECT 1'), timeout]);
      return true;
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
