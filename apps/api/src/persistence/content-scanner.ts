import {
  ClamAvScanner,
  SignatureContentScanner,
  UnconfiguredContentScanner,
  type ContentScanner,
} from '@taxsuite/security';

/**
 * Scanner selection. Production accepts only a real antivirus engine; the
 * deterministic signature scanner exists for development and tests and must
 * never be the production scanner. Unknown driver values fail at startup.
 */
export function contentScannerFromEnv(env: NodeJS.ProcessEnv = process.env): ContentScanner {
  const nodeEnv = env.NODE_ENV ?? 'development';
  const driver = env.SCANNER_DRIVER ?? (nodeEnv === 'production' ? undefined : 'unconfigured');

  if (nodeEnv === 'production' && driver !== 'clamav') {
    throw new Error(
      'Production requires SCANNER_DRIVER=clamav. The signature scanner is a ' +
        'development/test tool and cannot satisfy the upload gate.',
    );
  }

  if (driver === 'clamav') {
    const host = env.CLAMAV_HOST;
    if (!host) {
      throw new Error('SCANNER_DRIVER=clamav requires CLAMAV_HOST');
    }
    const port = env.CLAMAV_PORT ? Number(env.CLAMAV_PORT) : 3310;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`CLAMAV_PORT must be a valid TCP port, got ${env.CLAMAV_PORT}`);
    }
    return new ClamAvScanner({
      host,
      port,
      ...(env.CLAMAV_TIMEOUT_MS ? { timeoutMs: Number(env.CLAMAV_TIMEOUT_MS) } : {}),
      ...(env.CLAMAV_ENGINE_VERSION ? { engineVersion: env.CLAMAV_ENGINE_VERSION } : {}),
    });
  }

  if (driver === 'signature') return new SignatureContentScanner();
  if (driver === 'unconfigured') return new UnconfiguredContentScanner();
  throw new Error(`Unsupported SCANNER_DRIVER "${String(driver)}"`);
}
