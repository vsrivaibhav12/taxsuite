import { createHash } from 'node:crypto';

export type ScanVerdict = 'CLEAN' | 'INFECTED' | 'FAILED';

export interface ScanRequest {
  bytes: Buffer;
  mimeType: string;
  filename: string;
}

export interface ScanFinding {
  code: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  message: string;
  /** Byte offset or object path of the offending construct, when known. */
  location?: string;
}

export interface ScanResult {
  verdict: ScanVerdict;
  engine: string;
  engineVersion: string;
  findings: ScanFinding[];
  /** SHA-256 of the scanned bytes, so the result can be tied to a stored object. */
  sha256: string;
  scannedAt: string;
}

/**
 * Content-scanning boundary. A deployment plugs in an antivirus engine or an
 * online scanning service here; the application never assumes a particular
 * vendor. Implementations that cannot decide must return FAILED, and the
 * caller treats that as a closed gate.
 */
export interface ContentScanner {
  readonly name: string;
  scan(request: ScanRequest): Promise<ScanResult>;
}

export class ScanUnavailableError extends Error {
  constructor(message = 'Content scanning is not configured') {
    super(message);
    this.name = 'ScanUnavailableError';
  }
}

/**
 * Default adapter used when no scanner is configured. It never returns CLEAN:
 * withholding judgement makes the upload gate fail closed instead of silently
 * accepting unscanned client documents.
 */
export class UnconfiguredContentScanner implements ContentScanner {
  readonly name = 'unconfigured';

  async scan(request: ScanRequest): Promise<ScanResult> {
    return {
      verdict: 'FAILED',
      engine: this.name,
      engineVersion: '0.0.0',
      findings: [
        {
          code: 'SCANNER_UNAVAILABLE',
          severity: 'CRITICAL',
          message:
            'No content scanner is configured; documents remain quarantined until scanning is available',
        },
      ],
      sha256: createHash('sha256').update(request.bytes).digest('hex'),
      scannedAt: new Date().toISOString(),
    };
  }
}

/**
 * Deterministic signature scanner for development and tests. It recognises the
 * EICAR test file and active-content constructs in PDFs. It is not a
 * substitute for a production antivirus engine, and its name says so.
 */
export class SignatureContentScanner implements ContentScanner {
  readonly name = 'signature-scanner';

  static readonly VERSION = '1.0.0';

  private static readonly EICAR =
    'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

  private static readonly PDF_ACTIVE_CONTENT = [
    '/JavaScript',
    '/JS',
    '/Launch',
    '/OpenAction',
    '/AA',
    '/EmbeddedFile',
    '/RichMedia',
    '/AcroForm',
  ] as const;

  async scan(request: ScanRequest): Promise<ScanResult> {
    const findings: ScanFinding[] = [];
    const text = request.bytes.toString('latin1');

    if (text.includes(SignatureContentScanner.EICAR)) {
      findings.push({
        code: 'EICAR_TEST_SIGNATURE',
        severity: 'CRITICAL',
        message: 'EICAR anti-virus test signature found',
        location: `offset:${text.indexOf(SignatureContentScanner.EICAR)}`,
      });
    }

    if (request.mimeType === 'application/pdf') {
      if (request.bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
        findings.push({
          code: 'PDF_MAGIC_MISMATCH',
          severity: 'CRITICAL',
          message: 'The bytes claim to be a PDF but do not start with %PDF-',
        });
      }
      for (const marker of SignatureContentScanner.PDF_ACTIVE_CONTENT) {
        const offset = text.indexOf(marker);
        if (offset >= 0) {
          findings.push({
            code: 'PDF_ACTIVE_CONTENT',
            severity: 'WARNING',
            message: `PDF contains ${marker}, which can execute or embed active content`,
            location: `offset:${offset}`,
          });
        }
      }
    }

    const infected = findings.some((finding) => finding.severity === 'CRITICAL');
    return {
      verdict: infected ? 'INFECTED' : 'CLEAN',
      engine: this.name,
      engineVersion: SignatureContentScanner.VERSION,
      findings,
      sha256: createHash('sha256').update(request.bytes).digest('hex'),
      scannedAt: new Date().toISOString(),
    };
  }
}
