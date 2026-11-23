import { describe, expect, it } from 'vitest';
import { OFFICIAL_SOURCE_FORMATS, officialSourceFormat } from './official-sources';
import { SYNTHETIC_FORM26AS_CSV, syntheticAis, syntheticPrefill } from './fixtures';
import { detectFormat, validateSample, type SampleManifestEntry } from './sample-validation';

const entry = (over: Partial<SampleManifestEntry> = {}): SampleManifestEntry => ({
  id: 'S1',
  file: 'x',
  sourceType: 'AIS',
  format: 'JSON',
  origin: 'SYNTHETIC',
  retrievedOn: '2026-07-01',
  ...over,
});
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
const AUTH = { authorisedBy: 'Synthetic CA', authorisedOn: '2026-11-01' };

describe('official source register', () => {
  it('claims no verified official format and no adapter', () => {
    expect(OFFICIAL_SOURCE_FORMATS.every((f) => f.status === 'UNVERIFIED_NO_ADAPTER')).toBe(true);
    expect(OFFICIAL_SOURCE_FORMATS.every((f) => f.adapter === null)).toBe(true);
  });
  it('does not treat Form 26AS CSV or JSON as an official portal download', () => {
    expect(officialSourceFormat('FORM_26AS', 'CSV')?.portalOffers).toBe(false);
    expect(officialSourceFormat('FORM_26AS', 'JSON')).toBeUndefined();
  });
});

describe('Form 16 and historical return samples', () => {
  it('registers them as unverified and records source metadata without values', async () => {
    expect(officialSourceFormat('FORM_16', 'PDF')?.status).toBe('UNVERIFIED_NO_ADAPTER');
    expect(officialSourceFormat('HISTORICAL_RETURN', 'JSON')?.adapter).toBeNull();
    const report = await validateSample(
      entry({
        sourceType: 'HISTORICAL_RETURN',
        origin: 'OFFICIAL_PORTAL_DOWNLOAD',
        authorisation: AUTH,
        assessmentYear: '2025-26',
        utilityVersion: 'utility 1.2',
        portalFormatRevision: 'rev A',
      }),
      json({ section: { value: 1 } }),
    );
    expect(report.outcome).toBe('OFFICIAL_SOURCE_NO_ADAPTER');
    expect(report.assessmentYear).toBe('2025-26');
    expect(report.utilityVersion).toBe('utility 1.2');
    expect(report.retrievedOn).toBe('2026-07-01');
  });
  it('has no contract adapter for a synthetic Form 16', async () => {
    const report = await validateSample(
      entry({ sourceType: 'FORM_16', format: 'PDF' }),
      Buffer.from('%PDF-1.7 x'),
    );
    expect(report.outcome).toBe('REJECTED_BY_CONTRACT_ADAPTER');
    expect(report.rejectionReason).toContain('No TaxSuite contract adapter');
  });
});

describe('format detection', () => {
  it('recognises PDF, XLSX, JSON, HTML, CSV and text without parsing values', () => {
    expect(detectFormat(Buffer.from('%PDF-1.7 x'))).toBe('PDF');
    expect(detectFormat(Buffer.from([0x50, 0x4b, 3, 4]))).toBe('XLSX');
    expect(detectFormat(Buffer.from(' {"a":1}'))).toBe('JSON');
    expect(detectFormat(Buffer.from('<!DOCTYPE html><p>'))).toBe('HTML');
    expect(detectFormat(Buffer.from('a,b\n1,2'))).toBe('CSV');
    expect(detectFormat(Buffer.from('plain words'))).toBe('TEXT');
  });
});

describe('sample validation', () => {
  it('accepts synthetic contract files with counts and a hash, and never claims compatibility', async () => {
    const report = await validateSample(entry(), json(syntheticAis()));
    expect(report.outcome).toBe('ACCEPTED_BY_CONTRACT_ADAPTER');
    expect(report.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(report.officialCompatibility).toBe('NOT_CLAIMED');
    expect(report.recordCounts['TDS']).toBeGreaterThan(0);
    expect(JSON.stringify(report)).not.toContain('Synthetic Employer');
  });

  it('accepts the Form 26AS and prefill contracts', async () => {
    const f26 = await validateSample(
      entry({ sourceType: 'FORM_26AS', format: 'CSV' }),
      Buffer.from(SYNTHETIC_FORM26AS_CSV),
    );
    expect(f26.outcome).toBe('ACCEPTED_BY_CONTRACT_ADAPTER');
    const prefill = await validateSample(
      entry({ sourceType: 'TAXPAYER_PREFILL' }),
      json(syntheticPrefill()),
    );
    expect(prefill.outcome).toBe('ACCEPTED_BY_CONTRACT_ADAPTER');
  });

  it('reports unread fields and rejection reasons without values', async () => {
    const withExtra = { ...syntheticAis(), extraSection: { x: 1 } };
    expect((await validateSample(entry(), json(withExtra))).unreadFieldCount).toBeGreaterThan(0);
    const bad = await validateSample(entry(), json({ contract: 'taxsuite.ais.v9', records: [] }));
    expect(bad.outcome).toBe('REJECTED_BY_CONTRACT_ADAPTER');
    expect(bad.rejectionReason).toContain('unsupported contract');
  });

  it('never runs an official portal download through a contract adapter', async () => {
    const report = await validateSample(
      entry({ origin: 'OFFICIAL_PORTAL_DOWNLOAD', authorisation: AUTH }),
      json({ portalShape: { rows: [{ a: 1 }] } }),
    );
    expect(report.outcome).toBe('OFFICIAL_SOURCE_NO_ADAPTER');
    expect(report.adapter).toBeNull();
    expect(report.officialCompatibility).toBe('NOT_CLAIMED');
    expect(report.structure).toEqual({ paths: ['/portalShape/rows[]/a'], truncated: false });
  });

  it('blocks a real download without authorisation, with a wrong hash or a wrong format', async () => {
    const content = json({ a: 1 });
    const unauthorised = await validateSample(
      entry({ origin: 'OFFICIAL_PORTAL_DOWNLOAD' }),
      content,
    );
    expect(unauthorised.outcome).toBe('BLOCKED');
    expect(unauthorised.blockers.join()).toContain('authorisation');
    const wrongHash = await validateSample(entry({ sha256: 'a'.repeat(64) }), content);
    expect(wrongHash.blockers.join()).toContain('SHA-256');
    const wrongFormat = await validateSample(entry({ format: 'CSV' }), content);
    expect(wrongFormat.blockers.join()).toContain('looks like JSON');
  });

  it('counts PAN-shaped values but never echoes them', async () => {
    const report = await validateSample(
      entry({ origin: 'OFFICIAL_PORTAL_DOWNLOAD', authorisation: AUTH }),
      json({ identity: 'ABCDE1234F' }),
    );
    expect(report.plaintextPanShapedCount).toBe(1);
    expect(JSON.stringify(report)).not.toContain('ABCDE1234F');
  });

  it('notes that binary formats were not scanned for PAN-shaped values', async () => {
    const report = await validateSample(
      entry({ origin: 'OFFICIAL_PORTAL_DOWNLOAD', format: 'PDF', authorisation: AUTH }),
      Buffer.from('%PDF-1.7 synthetic'),
    );
    expect(report.outcome).toBe('OFFICIAL_SOURCE_NO_ADAPTER');
    expect(report.plaintextPanShapedCount).toBeNull();
    expect(report.warnings.join()).toContain('not scanned');
  });

  it('echoes a CSV header only when it holds no digits or identifiers', async () => {
    const ok = await validateSample(
      entry({
        origin: 'OFFICIAL_PORTAL_DOWNLOAD',
        sourceType: 'AIS',
        format: 'CSV',
        authorisation: AUTH,
      }),
      Buffer.from('Information Category,Amount\nSalary,100'),
    );
    expect(ok.structure).toEqual({ header: 'Information Category,Amount' });
    const data = await validateSample(
      entry({
        origin: 'OFFICIAL_PORTAL_DOWNLOAD',
        sourceType: 'AIS',
        format: 'CSV',
        authorisation: AUTH,
      }),
      Buffer.from('Ramesh,12345\nx,y'),
    );
    expect(data.structure).toEqual({ header: null });
  });
});
