import type { Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { createRateLimit } from './rate-limit.js';

function harness(max = 2) {
  const limiter = createRateLimit({
    name: 'auth',
    windowMs: 60_000,
    max,
    key: () => 'client-1',
  });
  const headers: Record<string, string> = {};
  const response = {
    statusCode: 0,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      headers[name] = value;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    type() {
      return this;
    },
    send(body: unknown) {
      this.body = body;
      return this;
    },
  };
  let nextCalls = 0;
  const call = () => {
    limiter({ ip: '127.0.0.1' } as Request, response as unknown as Response, () => {
      nextCalls += 1;
    });
    return { headers, response, nextCalls };
  };
  return { call };
}

describe('rate limiting', () => {
  it('allows requests up to the limit and rejects the next one', () => {
    const { call } = harness(2);
    expect(call().nextCalls).toBe(1);
    expect(call().nextCalls).toBe(2);

    const limited = call();
    expect(limited.nextCalls).toBe(2);
    expect(limited.response.statusCode).toBe(429);
    expect(limited.response.body).toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });
    expect(limited.headers['Retry-After']).toBeDefined();
    expect(limited.headers['RateLimit-Limit']).toBe('2');
  });

  it('keeps separate counters per limiter name', () => {
    const auth = harness(1);
    const upload = createRateLimit({
      name: 'upload',
      windowMs: 60_000,
      max: 1,
      key: () => 'client-1',
    });
    let next = 0;
    auth.call();
    upload({ ip: '127.0.0.1' } as Request, {
      setHeader: () => undefined,
      status: () => ({ type: () => ({ send: () => undefined }) }),
    } as unknown as Response, () => {
      next += 1;
    });
    expect(next).toBe(1);
  });

  it('can be disabled explicitly for automated tests', () => {
    process.env.RATE_LIMIT_DISABLED = 'true';
    try {
      const { call } = harness(0);
      expect(call().nextCalls).toBe(1);
    } finally {
      delete process.env.RATE_LIMIT_DISABLED;
    }
  });
});
