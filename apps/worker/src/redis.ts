import type { ConnectionOptions } from 'bullmq';

export function redisConnectionFromUrl(rawUrl: string): ConnectionOptions {
  const url = new URL(rawUrl);
  if (url.protocol !== 'redis:' && url.protocol !== 'rediss:') {
    throw new Error(`REDIS_URL must use redis:// or rediss:// (received ${url.protocol})`);
  }
  const dbSegment = url.pathname.replace(/^\//, '');
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 6379,
    username: url.username || undefined,
    password: url.password || undefined,
    db: dbSegment ? Number(dbSegment) : 0,
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}
