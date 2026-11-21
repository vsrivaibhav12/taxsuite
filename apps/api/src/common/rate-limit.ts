import type { Request, RequestHandler, Response } from 'express';

export interface RateLimitOptions {
  name: string;
  windowMs: number;
  max: number;
  /** Override for tests; defaults to the client IP address. */
  key?: (request: Request) => string;
}

interface WindowCounter {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window, in-process rate limiter for authentication, uploads and
 * extraction. It protects a single API instance; a multi-instance deployment
 * must move the counter to Redis, which is not available in this environment.
 */
export function createRateLimit(options: RateLimitOptions): RequestHandler {
  const counters = new Map<string, WindowCounter>();
  const keyOf = options.key ?? ((request: Request) => request.ip ?? 'unknown');

  return (request: Request, response: Response, next) => {
    if (process.env.RATE_LIMIT_DISABLED === 'true') {
      next();
      return;
    }

    const now = Date.now();
    if (counters.size > 10_000) {
      for (const [key, entry] of counters) {
        if (entry.resetAt <= now) counters.delete(key);
      }
    }

    const key = `${options.name}:${keyOf(request)}`;
    const current = counters.get(key);
    const entry =
      current && current.resetAt > now
        ? current
        : { count: 0, resetAt: now + options.windowMs };
    entry.count += 1;
    counters.set(key, entry);

    const remaining = Math.max(0, options.max - entry.count);
    response.setHeader('RateLimit-Limit', String(options.max));
    response.setHeader('RateLimit-Remaining', String(remaining));
    response.setHeader('RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      response.setHeader('Retry-After', String(retryAfter));
      response.status(429).type('application/problem+json').send({
        type: 'about:blank',
        title: 'Too Many Requests',
        status: 429,
        code: 'RATE_LIMITED',
        detail: `Too many ${options.name} requests; retry after ${retryAfter} seconds`,
      });
      return;
    }

    next();
  };
}
