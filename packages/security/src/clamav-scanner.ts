import { createHash } from 'node:crypto';
import { connect, type Socket } from 'node:net';
import type { ContentScanner, ScanFinding, ScanRequest, ScanResult } from './content-scanner';

export interface ClamAvOptions {
  host: string;
  port?: number;
  timeoutMs?: number;
  engineVersion?: string;
}

/**
 * ClamAV adapter speaking the clamd INSTREAM protocol over TCP. The application
 * treats any failure to obtain a verdict as FAILED, so an unreachable daemon
 * keeps documents quarantined rather than admitting them unscanned.
 */
export class ClamAvScanner implements ContentScanner {
  readonly name = 'clamav';

  private readonly host: string;
  private readonly port: number;
  private readonly timeoutMs: number;
  private readonly engineVersion: string;

  constructor(options: ClamAvOptions) {
    this.host = options.host;
    this.port = options.port ?? 3310;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.engineVersion = options.engineVersion ?? 'unknown';
  }

  async scan(request: ScanRequest): Promise<ScanResult> {
    const sha256 = createHash('sha256').update(request.bytes).digest('hex');
    try {
      const response = await this.send(request.bytes);
      return this.toResult(response, sha256);
    } catch (error) {
      return {
        verdict: 'FAILED',
        engine: this.name,
        engineVersion: this.engineVersion,
        findings: [
          {
            code: 'SCANNER_UNAVAILABLE',
            severity: 'CRITICAL',
            message: `ClamAV did not return a verdict: ${
              error instanceof Error ? error.message : String(error)
            }`,
          },
        ],
        sha256,
        scannedAt: new Date().toISOString(),
      };
    }
  }

  private toResult(response: string, sha256: string): ScanResult {
    const text = response.replace(/\0+$/, '').trim();
    const findings: ScanFinding[] = [];
    let verdict: ScanResult['verdict'] = 'FAILED';

    if (text.endsWith('OK')) {
      verdict = 'CLEAN';
    } else if (/FOUND$/.test(text)) {
      verdict = 'INFECTED';
      const signature = text.replace(/^stream:\s*/, '').replace(/\s+FOUND$/, '');
      findings.push({
        code: 'AV_SIGNATURE',
        severity: 'CRITICAL',
        message: `ClamAV detected ${signature || 'malicious content'}`,
        location: 'clamd:INSTREAM',
      });
    } else {
      findings.push({
        code: 'SCANNER_ERROR',
        severity: 'CRITICAL',
        message: `ClamAV returned an unrecognised response: ${text.slice(0, 200)}`,
      });
    }

    return {
      verdict,
      engine: this.name,
      engineVersion: this.engineVersion,
      findings,
      sha256,
      scannedAt: new Date().toISOString(),
    };
  }

  private send(bytes: Buffer): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const socket: Socket = connect({ host: this.host, port: this.port });
      const chunks: Buffer[] = [];
      let settled = false;

      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (error) reject(error);
        else resolve(Buffer.concat(chunks).toString('latin1'));
      };

      socket.setTimeout(this.timeoutMs, () => finish(new Error('clamd timed out')));
      socket.on('error', (error) => finish(error));
      socket.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        if (chunk.includes(0)) finish();
      });
      socket.on('close', () => finish());
      socket.on('connect', () => {
        socket.write(Buffer.from('zINSTREAM\0', 'latin1'));
        const size = Buffer.alloc(4);
        size.writeUInt32BE(bytes.length, 0);
        socket.write(size);
        socket.write(bytes);
        socket.write(Buffer.alloc(4));
      });
    });
  }
}
