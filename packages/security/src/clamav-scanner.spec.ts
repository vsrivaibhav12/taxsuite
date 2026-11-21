import { createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ClamAvScanner } from './clamav-scanner';

function fakeClamd(reply: (stream: Buffer) => string): Promise<{ server: Server; port: number }> {
  return new Promise((resolve) => {
    const server = createServer((socket: Socket) => {
      let buffer = Buffer.alloc(0);
      let stream = Buffer.alloc(0);
      let state: 'command' | 'length' | 'body' | 'done' = 'command';
      let remaining = 0;
      socket.on('data', (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        for (;;) {
          if (state === 'command') {
            if (buffer.length < 10) return;
            if (buffer.subarray(0, 9).toString('latin1') !== 'zINSTREAM') return;
            buffer = buffer.subarray(10);
            state = 'length';
          } else if (state === 'length') {
            if (buffer.length < 4) return;
            remaining = buffer.readUInt32BE(0);
            buffer = buffer.subarray(4);
            state = remaining === 0 ? 'done' : 'body';
          } else if (state === 'body') {
            if (buffer.length < remaining) {
              stream = Buffer.concat([stream, buffer]);
              remaining -= buffer.length;
              buffer = Buffer.alloc(0);
              return;
            }
            stream = Buffer.concat([stream, buffer.subarray(0, remaining)]);
            buffer = buffer.subarray(remaining);
            state = 'length';
          } else {
            socket.end(`${reply(stream)}\0`);
            return;
          }
        }
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('no port');
      resolve({ server, port: address.port });
    });
  });
}

describe('ClamAV scanner adapter', () => {
  let server: Server | undefined;

  afterEach(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
  });

  it('reports CLEAN when clamd returns OK', async () => {
    const fake = await fakeClamd(() => 'stream: OK');
    server = fake.server;
    const result = await new ClamAvScanner({ host: '127.0.0.1', port: fake.port }).scan({
      bytes: Buffer.from('innocent client document'),
      mimeType: 'application/pdf',
      filename: 'form16.pdf',
    });
    expect(result.verdict).toBe('CLEAN');
    expect(result.engine).toBe('clamav');
    expect(result.sha256).toHaveLength(64);
  });

  it('reports INFECTED with the signature when clamd finds malware', async () => {
    const fake = await fakeClamd(() => 'stream: Win.Test.EICAR_HDB-1 FOUND');
    server = fake.server;
    const result = await new ClamAvScanner({ host: '127.0.0.1', port: fake.port }).scan({
      bytes: Buffer.from('malicious'),
      mimeType: 'application/octet-stream',
      filename: 'payload.bin',
    });
    expect(result.verdict).toBe('INFECTED');
    expect(result.findings[0]).toMatchObject({ code: 'AV_SIGNATURE', severity: 'CRITICAL' });
    expect(result.findings[0]?.message).toContain('Win.Test.EICAR_HDB-1');
  });

  it('fails closed when clamd returns an unrecognised response', async () => {
    const fake = await fakeClamd(() => 'stream: ERROR');
    server = fake.server;
    const result = await new ClamAvScanner({ host: '127.0.0.1', port: fake.port }).scan({
      bytes: Buffer.from('x'),
      mimeType: 'application/pdf',
      filename: 'x.pdf',
    });
    expect(result.verdict).toBe('FAILED');
    expect(result.findings[0]?.code).toBe('SCANNER_ERROR');
  });

  it('fails closed when clamd is unreachable', async () => {
    const result = await new ClamAvScanner({
      host: '127.0.0.1',
      port: 1,
      timeoutMs: 500,
    }).scan({
      bytes: Buffer.from('x'),
      mimeType: 'application/pdf',
      filename: 'x.pdf',
    });
    expect(result.verdict).toBe('FAILED');
    expect(result.findings[0]?.code).toBe('SCANNER_UNAVAILABLE');
  });
});
