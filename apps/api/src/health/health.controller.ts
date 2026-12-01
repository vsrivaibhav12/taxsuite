import { Controller, Get, Inject, Res, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { Pool } from 'pg';
import { Public } from '../auth/decorators.js';
import { PG_POOL } from '../persistence/persistence.module.js';

const API_VERSION = '1.0.0';
const DATABASE_CHECK_TIMEOUT_MS = 2_000;
/** The queue the document-extraction worker listens on; a connected worker here means ingestion can run. */
const INGESTION_QUEUE = 'document-ingestion';

function connectionFrom(rawUrl: string) {
  const url = new URL(rawUrl);
  const db = url.pathname.replace(/^\//, '');
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 6379,
    username: url.username || undefined,
    password: url.password || undefined,
    db: db ? Number(db) : 0,
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    // Fail a probe quickly instead of retrying forever while Redis is away.
    maxRetriesPerRequest: 1,
  };
}

interface ReadinessBody {
  status: 'ok' | 'degraded';
  version: string;
  dependencies: Record<string, 'up' | 'down'>;
}

@Controller('health')
export class HealthController implements OnModuleDestroy {
  private probe: Queue | undefined;

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onModuleDestroy(): Promise<void> {
    await this.probe?.close().catch(() => undefined);
  }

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
    // Redis and the worker are checked only when jobs really go through BullMQ; with the inline
    // queue there is nothing to be down.
    const queue = await this.queueUp();
    const healthy = database && (queue === null || (queue.redis && queue.worker));
    if (!healthy) response.status(503);
    return {
      status: healthy ? 'ok' : 'degraded',
      version: API_VERSION,
      dependencies: {
        database: database ? 'up' : 'down',
        ...(queue === null
          ? {}
          : { redis: queue.redis ? 'up' : 'down', worker: queue.worker ? 'up' : 'down' }),
      },
    };
  }

  /** Redis round trip and worker heartbeat, or null when BullMQ is not in use. */
  private async queueUp(): Promise<{ redis: boolean; worker: boolean } | null> {
    const url = process.env['REDIS_URL'];
    if (process.env['QUEUE_DRIVER'] !== 'bullmq' || !url) return null;
    let timer: NodeJS.Timeout | undefined;
    try {
      this.probe ??= new Queue(INGESTION_QUEUE, { connection: connectionFrom(url) });
      const probe = this.probe;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), DATABASE_CHECK_TIMEOUT_MS);
      });
      const check = (async () => {
        await probe.waitUntilReady();
        // Counts the workers currently connected to the queue, so a stopped worker shows as down.
        const workers = await probe.getWorkersCount();
        return { redis: true, worker: workers > 0 };
      })();
      return await Promise.race([check, timeout]);
    } catch {
      return { redis: false, worker: false };
    } finally {
      if (timer) clearTimeout(timer);
    }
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
