import {
  ClamAvScanner,
  SignatureContentScanner,
  UnconfiguredContentScanner,
} from '@taxsuite/security';
import { describe, expect, it } from 'vitest';
import { contentScannerFromEnv } from './content-scanner.js';

describe('content scanner configuration', () => {
  it('refuses the signature scanner in production', () => {
    expect(() =>
      contentScannerFromEnv({ NODE_ENV: 'production', SCANNER_DRIVER: 'signature' }),
    ).toThrow(/requires SCANNER_DRIVER=clamav/);
  });

  it('refuses an unset or unconfigured scanner in production', () => {
    expect(() => contentScannerFromEnv({ NODE_ENV: 'production' })).toThrow(/clamav/);
    expect(() =>
      contentScannerFromEnv({ NODE_ENV: 'production', SCANNER_DRIVER: 'unconfigured' }),
    ).toThrow(/clamav/);
  });

  it('requires a ClamAV host when ClamAV is selected', () => {
    expect(() =>
      contentScannerFromEnv({ NODE_ENV: 'production', SCANNER_DRIVER: 'clamav' }),
    ).toThrow(/CLAMAV_HOST/);
  });

  it('builds the ClamAV adapter for production', () => {
    const scanner = contentScannerFromEnv({
      NODE_ENV: 'production',
      SCANNER_DRIVER: 'clamav',
      CLAMAV_HOST: 'clamav.internal',
      CLAMAV_PORT: '3310',
      CLAMAV_ENGINE_VERSION: '1.4.1',
    });
    expect(scanner).toBeInstanceOf(ClamAvScanner);
    expect(scanner.name).toBe('clamav');
  });

  it('allows the signature scanner only outside production', () => {
    expect(contentScannerFromEnv({ NODE_ENV: 'development', SCANNER_DRIVER: 'signature' }))
      .toBeInstanceOf(SignatureContentScanner);
    expect(contentScannerFromEnv({ NODE_ENV: 'test', SCANNER_DRIVER: 'signature' }))
      .toBeInstanceOf(SignatureContentScanner);
  });

  it('fails closed when no scanner is configured in development', () => {
    expect(contentScannerFromEnv({ NODE_ENV: 'development' })).toBeInstanceOf(
      UnconfiguredContentScanner,
    );
  });

  it('rejects unknown drivers instead of silently falling back', () => {
    expect(() =>
      contentScannerFromEnv({ NODE_ENV: 'development', SCANNER_DRIVER: 'trend-micro' }),
    ).toThrow(/Unsupported SCANNER_DRIVER/);
  });
});
