import type { NestExpressApplication } from '@nestjs/platform-express';
import type { components, paths } from '@taxsuite/api-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap.js';

type HealthResponse = paths['/health']['get']['responses'][200]['content']['application/json'];
type ApiError = components['schemas']['ApiError'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ID = '11111111-1111-4111-8111-111111111111';
const DOCUMENT_WORKFLOW_ROUTES: Array<
  [method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string]
> = [
  ['get', '/api/v1/tax-periods'],
  ['get', `/api/v1/tax-cases/${ID}/documents`],
  ['post', `/api/v1/tax-cases/${ID}/documents/upload-intents`],
  ['post', `/api/v1/tax-cases/${ID}/documents`],
  ['put', '/api/v1/document-uploads/test-upload-token-value'],
  ['get', `/api/v1/documents/${ID}`],
  ['get', `/api/v1/documents/${ID}/content`],
  ['post', `/api/v1/documents/${ID}/scan`],
  ['post', `/api/v1/documents/${ID}/process`],
  ['get', `/api/v1/documents/${ID}/extraction`],
  ['post', `/api/v1/documents/${ID}/extracted-facts/${ID}/review`],
  ['get', `/api/v1/documents/${ID}/extracted-facts/${ID}/history`],
  ['post', `/api/v1/jobs/${ID}/replay`],
  ['get', `/api/v1/tax-cases/${ID}/facts`],
  ['post', `/api/v1/tax-cases/${ID}/facts`],
  ['post', `/api/v1/tax-cases/${ID}/facts/${ID}/confirm`],
  ['get', `/api/v1/tax-cases/${ID}/input-snapshots`],
  ['post', `/api/v1/tax-cases/${ID}/input-snapshots`],
  ['get', `/api/v1/tax-cases/${ID}/input-snapshots/${ID}`],
  ['get', `/api/v1/tax-cases/${ID}/input-snapshot-requirements`],
  ['get', `/api/v1/clients/${ID}/taxpayer-profile`],
  ['put', `/api/v1/clients/${ID}/taxpayer-profile`],
  ['get', '/api/v1/firm-members'],
  ['get', `/api/v1/tax-cases/${ID}/income-items`],
  ['post', `/api/v1/tax-cases/${ID}/income-items`],
  ['get', `/api/v1/tax-cases/${ID}/deductions`],
  ['post', `/api/v1/tax-cases/${ID}/deductions`],
  ['get', `/api/v1/tax-cases/${ID}/tax-credits`],
  ['post', `/api/v1/tax-cases/${ID}/tax-credits`],
  ['get', `/api/v1/tax-cases/${ID}/elections`],
  ['post', `/api/v1/tax-cases/${ID}/elections`],
  ['post', `/api/v1/tax-cases/${ID}/reconciliations`],
  ['get', `/api/v1/tax-cases/${ID}/reconciliations`],
  ['get', `/api/v1/tax-cases/${ID}/reconciliations/${ID}`],
  ['get', `/api/v1/tax-cases/${ID}/reconciliations/${ID}/items`],
  ['patch', `/api/v1/tax-cases/${ID}/reconciliations/${ID}/items/${ID}`],
  ['get', `/api/v1/tax-cases/${ID}/calculations`],
  ['post', `/api/v1/tax-cases/${ID}/calculations`],
  ['get', `/api/v1/tax-cases/${ID}/calculations/${ID}`],
  ['post', `/api/v1/tax-cases/${ID}/calculations/${ID}/approvals`],
  ['post', '/api/v1/intimations/ingest'],
  ['get', `/api/v1/tax-cases/${ID}/notices`],
  ['post', `/api/v1/tax-cases/${ID}/notices`],
  ['get', `/api/v1/tax-cases/${ID}/notices/${ID}`],
  ['patch', `/api/v1/tax-cases/${ID}/notices/${ID}`],
  ['delete', `/api/v1/tax-cases/${ID}/notices/${ID}`],
];

describe('HTTP contract', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('health response matches the published contract', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-correlation-id']).toMatch(UUID);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['content-security-policy']).toBeDefined();

    const body: HealthResponse = {
      status: response.body.status,
      version: response.body.version,
    };
    expect(body).toEqual({ status: 'ok', version: '1.0.0' });
  });

  it('advertises rate limits on protected workflows', async () => {
    const response = await request(app.getHttpServer()).get(`/api/v1/documents/${ID}`);
    // The limiter is scaled up under NODE_ENV=test (×100) to keep test suites fast.
    expect(response.headers['ratelimit-limit']).toBe('12000');
    expect(response.headers['ratelimit-remaining']).toBeDefined();
  });

  it('echoes a valid inbound correlation id', async () => {
    const correlationId = 'test-correlation-0001';
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('x-correlation-id', correlationId);

    expect(response.status).toBe(200);
    expect(response.headers['x-correlation-id']).toBe(correlationId);
  });

  it('replaces an invalid correlation id', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('x-correlation-id', 'not allowed characters');

    expect(response.status).toBe(200);
    expect(response.headers['x-correlation-id']).toMatch(UUID);
    expect(response.headers['x-correlation-id']).not.toBe('not allowed characters');
  });

  it('mounts every published document and input workflow route', async () => {
    for (const [method, url] of DOCUMENT_WORKFLOW_ROUTES) {
      const response = await request(app.getHttpServer())[method](url);
      expect(response.status, `${method.toUpperCase()} ${url}`).toBe(401);
      expect(response.body.code, `${method.toUpperCase()} ${url}`).toBe('UNAUTHENTICATED');
    }
  });

  it('does not expose retained document bytes without authentication', async () => {
    const response = await request(app.getHttpServer()).get(`/api/v1/documents/${ID}/content`);
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('returns a contract-valid problem+json body for unknown routes', async () => {
    const correlationId = 'test-correlation-0404';
    const response = await request(app.getHttpServer())
      .get('/api/v1/not-a-route')
      .set('x-correlation-id', correlationId);

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.headers['x-correlation-id']).toBe(correlationId);

    const body: ApiError = {
      type: response.body.type,
      title: response.body.title,
      status: response.body.status,
      code: response.body.code,
      traceId: response.body.traceId,
    };

    expect(body).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      title: 'Not Found',
      traceId: correlationId,
    });
    expect(response.body.instance).toBe('/api/v1/not-a-route');
  });
});
