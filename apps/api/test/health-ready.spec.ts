import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap.js';

const RESTRICTED_ROLE = {
  rows: [{ role: 'taxsuite_app', is_superuser: false, bypass_rls: false, owned_tables: '0' }],
};

/** A pool that passes the start-up role check, then behaves as `afterStart` says. */
function fakePool(afterStart: () => Promise<unknown>): Pool {
  let first = true;
  return {
    query: async () => {
      if (first) {
        first = false;
        return RESTRICTED_ROLE;
      }
      return afterStart();
    },
    end: async () => undefined,
  } as unknown as Pool;
}

async function appWithPool(pool: Pool): Promise<NestExpressApplication> {
  const app = await createApp({ pool });
  await app.init();
  return app;
}

describe('GET /health/ready', () => {
  let app: NestExpressApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('reports ready when the database answers', async () => {
    app = await appWithPool(fakePool(async () => ({ rows: [{ ok: 1 }] })));

    const response = await request(app.getHttpServer()).get('/api/v1/health/ready');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ok',
      version: '1.0.0',
      dependencies: { database: 'up' },
    });
  });

  it('returns 503 without leaking the error when the database fails', async () => {
    app = await appWithPool(
      fakePool(async () => {
        throw new Error('connect ECONNREFUSED db.internal.example:5432');
      }),
    );

    const response = await request(app.getHttpServer()).get('/api/v1/health/ready');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'degraded',
      version: '1.0.0',
      dependencies: { database: 'down' },
    });
    expect(JSON.stringify(response.body)).not.toContain('db.internal');
  });

  it('keeps liveness independent of the database', async () => {
    app = await appWithPool(
      fakePool(async () => {
        throw new Error('down');
      }),
    );

    const response = await request(app.getHttpServer()).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', version: '1.0.0' });
  });
});
