import { describe, expect, it } from 'vitest';
import { TaxSuiteClient, TaxSuiteError, type FetchLike, type ReturnPackage } from './api.js';
import { sha256Hex } from './encoding.js';

interface Call {
  url: string;
  init: RequestInit;
}

function clientWith(responses: Array<Response | (() => Response)>) {
  const calls: Call[] = [];
  const fetchStub: FetchLike = async (url, init = {}) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('unexpected request');
    return typeof next === 'function' ? next() : next;
  };
  const client = new TaxSuiteClient({
    baseUrl: 'https://tax.example.org/',
    fetch: fetchStub,
    csrfToken: async () => 'csrf-123',
  });
  return { client, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

describe('TaxSuiteClient', () => {
  it('sends the session cookie always and the CSRF token only on writes', async () => {
    const { client, calls } = clientWith([json({ items: [] }), json({ id: 'run', artifacts: [] })]);
    await client.listCases();
    await client.sendCapture(
      '11111111-1111-4111-8111-111111111111',
      'AIS_PDF',
      'a.pdf',
      Uint8Array.of(1),
    );

    expect(calls[0]?.url).toBe(
      'https://tax.example.org/api/v1/tax-cases?assignedTo=me&assignedRole=either&limit=100',
    );
    expect(calls[0]?.init.credentials).toBe('include');
    expect(new Headers(calls[0]?.init.headers).get('x-csrf-token')).toBeNull();
    expect(new Headers(calls[1]?.init.headers).get('x-csrf-token')).toBe('csrf-123');
  });

  it('sends a capture as raw bytes with a kind, an encoded name and a stable idempotency key', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.7 hello');
    const { client, calls } = clientWith([json({}), json({})]);
    const caseId = '11111111-1111-4111-8111-111111111111';
    await client.sendCapture(caseId, 'TIS_PDF', 'TIS 2025 (1).pdf', bytes);
    await client.sendCapture(caseId, 'TIS_PDF', 'TIS 2025 (1).pdf', bytes);

    const headers = new Headers(calls[0]?.init.headers);
    expect(calls[0]?.url).toBe(
      `https://tax.example.org/api/v1/tax-cases/${caseId}/portal-captures`,
    );
    expect(headers.get('content-type')).toBe('application/octet-stream');
    expect(headers.get('x-portal-kind')).toBe('TIS_PDF');
    expect(decodeURIComponent(headers.get('x-portal-filename') ?? '')).toBe('TIS 2025 (1).pdf');
    const key = headers.get('idempotency-key') ?? '';
    expect(key.length).toBeGreaterThanOrEqual(12);
    expect(new Headers(calls[1]?.init.headers).get('idempotency-key')).toBe(key);
  });

  it('turns 401, 403 and rejections into errors the panel can explain', async () => {
    const { client } = clientWith([
      json({}, 401),
      json({ detail: 'Role cannot perform package:download' }, 403),
      json({ errors: [{ message: 'The download is not a PDF' }] }, 422),
    ]);
    await expect(client.listCases()).rejects.toMatchObject({ kind: 'SIGN_IN_REQUIRED' });
    await expect(client.listCases()).rejects.toMatchObject({
      kind: 'FORBIDDEN',
      message: 'Role cannot perform package:download',
    });
    await expect(client.listCases()).rejects.toMatchObject({
      kind: 'REJECTED',
      message: 'The download is not a PDF',
    });
  });

  describe('approved package download', () => {
    const body = '{"a":1,"b":[2,3]}';
    const pkg = async (overrides: Partial<ReturnPackage> = {}): Promise<ReturnPackage> => ({
      id: '22222222-2222-4222-8222-222222222222',
      caseId: '11111111-1111-4111-8111-111111111111',
      formCode: 'ITR-1',
      packageVersion: 2,
      payloadSha256: await sha256Hex(new TextEncoder().encode(body)),
      validationStatus: 'PASSED',
      approvalStatus: 'APPROVED',
      isLocked: true,
      exportable: true,
      current: true,
      ...overrides,
    });
    const file = (sha: string) => () =>
      new Response(body, { status: 200, headers: { 'x-payload-sha256': sha } });

    it('returns the exact bytes when they match the approved hash', async () => {
      const approved = await pkg();
      const { client } = clientWith([file(approved.payloadSha256)]);
      const downloaded = await client.downloadApprovedPackage(approved);
      expect(new TextDecoder().decode(downloaded.bytes)).toBe(body);
      expect(downloaded.filename).toBe('return-package-ITR-1-v2.json');
    });

    it('refuses bytes that differ from the approved hash', async () => {
      const approved = await pkg({ payloadSha256: 'f'.repeat(64) });
      const { client } = clientWith([file('f'.repeat(64))]);
      await expect(client.downloadApprovedPackage(approved)).rejects.toBeInstanceOf(TaxSuiteError);
    });

    it('refuses when the server announces a different hash from the one it sent bytes for', async () => {
      const approved = await pkg();
      const { client } = clientWith([file('0'.repeat(64))]);
      await expect(client.downloadApprovedPackage(approved)).rejects.toThrow(/does not match/);
    });

    it('never downloads a package that is not approved and exportable', async () => {
      const { client, calls } = clientWith([]);
      await expect(
        client.downloadApprovedPackage(await pkg({ approvalStatus: 'PENDING' })),
      ).rejects.toThrow(/approved/);
      await expect(
        client.downloadApprovedPackage(await pkg({ exportable: false })),
      ).rejects.toThrow(/approved/);
      expect(calls).toHaveLength(0);
    });
  });

  it('records a manual portal filing with the confirmed acknowledgement only', async () => {
    const { client, calls } = clientWith([json({ id: 'f' }, 201)]);
    await client.recordManualFiling('22222222-2222-4222-8222-222222222222', {
      acknowledgementNumber: '123456789012345',
      filedOn: '2026-07-28',
    });
    expect(calls[0]?.url).toBe(
      'https://tax.example.org/api/v1/return-packages/22222222-2222-4222-8222-222222222222/filing-records',
    );
    const sent = JSON.parse(String(calls[0]?.init.body)) as Record<string, unknown>;
    expect(sent).toMatchObject({
      filingMode: 'MANUAL_PORTAL',
      filingStatus: 'SUBMITTED',
      acknowledgementNumber: '123456789012345',
      submittedAt: '2026-07-28T00:00:00+05:30',
    });
    expect(sent).not.toHaveProperty('verifiedAt');
  });
});
