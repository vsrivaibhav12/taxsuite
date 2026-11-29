import { describe, expect, it } from 'vitest';
import type { ExtractionInput, ExtractionResult } from '../index';
import {
  createProductionExtractionExecutor,
  createRawOfficialSourceTestExecutor,
} from '../factory';
import { SYNTHETIC_FORM26AS_TEXT } from './fixtures';
import { Form26asTextRawAdapter } from './raw-form26as-text';
import type { RawLayoutAdapter, RawLayoutVersion } from './raw-official-source';
import { PORTAL_ORIGINAL_CODE } from './portal-original';
import {
  RAW_OFFICIAL_SOURCE_CODE,
  RAW_OFFICIAL_SOURCE_VERSION,
  RawLayoutRegistry,
  RawOfficialSourceExtractor,
  maskIdentities,
  rawSourceType,
} from './raw-official-source';

const SHA = 'c'.repeat(64);

function input(
  documentType: string,
  format: ExtractionInput['format'],
  body: string,
): ExtractionInput {
  return {
    sourceDocumentId: '00000000-0000-4000-8000-0000000000d1',
    caseId: '00000000-0000-4000-8000-0000000000c1',
    documentType,
    objectKey: '',
    sha256: SHA,
    mimeType: format === 'TEXT' ? 'text/plain' : 'application/json',
    format,
    content: Buffer.from(body),
  };
}

describe('raw source type mapping', () => {
  it('maps *_RAW document types to source types', () => {
    expect(rawSourceType('FORM_26AS_RAW')).toBe('FORM_26AS');
    expect(rawSourceType('AIS_RAW')).toBe('AIS');
    expect(rawSourceType('TAXPAYER_PREFILL_RAW')).toBe('TAXPAYER_PREFILL');
    expect(rawSourceType('FORM_16')).toBeNull();
  });
});

describe('identity masking', () => {
  it('redacts PAN, TAN and Aadhaar-shaped tokens from diagnostic text', () => {
    const masked = maskIdentities('PAN ABCDE1234F, TAN HYDE01234B, Aadhaar 1234 5678 9012');
    expect(masked).toBe('PAN [PAN-REDACTED], TAN [TAN-REDACTED], Aadhaar [AADHAAR-REDACTED]');
    expect(masked).not.toContain('ABCDE1234F');
    expect(masked).not.toContain('HYDE01234B');
    expect(masked).not.toContain('1234 5678 9012');
  });
});

describe('raw layout registry', () => {
  it('refuses duplicate layout versions', () => {
    const registry = new RawLayoutRegistry();
    registry.register(new Form26asTextRawAdapter());
    expect(() => registry.register(new Form26asTextRawAdapter())).toThrow(/already registered/);
  });

  it('prefers a verified adapter over a candidate when both can parse', () => {
    class MockAdapter implements RawLayoutAdapter {
      constructor(readonly version: RawLayoutVersion) {}
      canParse(): boolean {
        return true;
      }
      parse(): ExtractionResult {
        return { status: 'COMPLETED', candidates: [], warnings: [] };
      }
    }
    const candidate = new MockAdapter({
      sourceType: 'FORM_26AS',
      format: 'TEXT',
      version: 'candidate',
      status: 'CANDIDATE',
    });
    const verified = new MockAdapter({
      sourceType: 'FORM_26AS',
      format: 'TEXT',
      version: 'verified',
      status: 'VERIFIED',
    });
    const registry = new RawLayoutRegistry();
    registry.register(candidate);
    registry.register(verified);
    const found = registry.find(
      input('FORM_26AS_RAW', 'TEXT', SYNTHETIC_FORM26AS_TEXT),
      'FORM_26AS',
    );
    expect(found?.version.status).toBe('VERIFIED');
  });
});

describe('raw official source extractor', () => {
  it('fails closed when no layout is registered', async () => {
    const extractor = new RawOfficialSourceExtractor(new RawLayoutRegistry());
    const result = await extractor.extract(input('FORM_26AS_RAW', 'TEXT', SYNTHETIC_FORM26AS_TEXT));
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toEqual([]);
    expect(result.warnings[0]).toMatch(/no verified or candidate layout/);
  });

  it('rejects a non-raw document type', async () => {
    const registry = new RawLayoutRegistry();
    registry.register(new Form26asTextRawAdapter());
    const extractor = new RawOfficialSourceExtractor(registry);
    const result = await extractor.extract(input('FORM_26AS', 'TEXT', SYNTHETIC_FORM26AS_TEXT));
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toEqual([]);
  });

  it('redacts identity-shaped tokens from failure messages', async () => {
    const registry = new RawLayoutRegistry();
    const extractor = new RawOfficialSourceExtractor(registry);
    const result = await extractor.extract(input('AIS_RAW', 'JSON', '{"pan":"ABCDE1234F"}'));
    expect(result.status).toBe('FAILED');
    expect(JSON.stringify(result)).not.toContain('ABCDE1234F');
  });
});

describe('Form 26AS text candidate adapter', () => {
  it('recognises the synthetic TRACES text shape', () => {
    expect(
      new Form26asTextRawAdapter().canParse(
        input('FORM_26AS_RAW', 'TEXT', SYNTHETIC_FORM26AS_TEXT),
      ),
    ).toBe(true);
    expect(
      new Form26asTextRawAdapter().canParse(input('FORM_26AS_RAW', 'TEXT', 'plain words')),
    ).toBe(false);
  });

  it('proposes one TDS fact per detail row plus a source fact', async () => {
    const result = await new Form26asTextRawAdapter().parse(
      input('FORM_26AS_RAW', 'TEXT', SYNTHETIC_FORM26AS_TEXT),
    );
    expect(result.status).toBe('COMPLETED');
    const facts = result.candidates.filter((candidate) =>
      candidate.factCode.startsWith('FORM26AS.TDS_ENTRY'),
    );
    expect(facts).toHaveLength(2);
    expect(facts[0]?.value).toMatchObject({
      source: 'FORM_26AS',
      recordType: 'TDS',
      partyName: 'Synthetic Employer Pvt Ltd',
      partyTan: 'SYNE12345A',
      section: '192',
      amountPaid: '1500000.00',
      taxDeducted: '100000.00',
      taxDeposited: '100000.00',
      transactionDate: '2026-03-31',
      bookingStatus: 'F',
    });
    expect(facts[1]?.value).toMatchObject({ section: '194A', taxDeducted: '3000.00' });
    expect(facts[1]?.provenance.locator).toMatchObject({ section: '194A' });

    const source = result.candidates.find((candidate) =>
      candidate.factCode.startsWith('IMPORT.SOURCE'),
    );
    expect(source?.value).toMatchObject({
      contract: 'taxsuite.raw.form26as.text.itrwala.v1-candidate',
      specStatus: 'CANDIDATE_NOT_OFFICIAL_LAYOUT',
      recordCount: 2,
      sha256: SHA,
    });
  });

  it('fails closed when a detail row does not match the header width', async () => {
    const bad = SYNTHETIC_FORM26AS_TEXT.replace('^ 2 ^ 194A', '^ 2 ^ 194A ^ EXTRA');
    const registry = new RawLayoutRegistry();
    registry.register(new Form26asTextRawAdapter());
    const extractor = new RawOfficialSourceExtractor(registry);
    const result = await extractor.extract(input('FORM_26AS_RAW', 'TEXT', bad));
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toEqual([]);
    expect(result.warnings[0]).toMatch(/non-standard/);
  });

  it('skips summary rows and maps only detail rows', async () => {
    const withSummary = [
      'PART-I ^ Details of Tax Deducted at Source',
      '^ Sr. No. ^ Section ^ Transaction Date ^ Status of Booking ^ Amount Paid / Credited(Rs.) ^ Tax Deducted(Rs.) ^ TDS Deposited(Rs.) ^ Name of Deductor ^ TAN of Deductor',
      '1 ^ 192 ^ 31-Mar-2026 ^ F ^ 1,500,000.00 ^ 100,000.00 ^ 100,000.00 ^ Summary Row ^ SYNE12345A',
      '^ 2 ^ 194A ^ 28-Feb-2026 ^ F ^ 30,000.00 ^ 3,000.00 ^ 3,000.00 ^ Synthetic FD Bank ^ SYNB12345B',
    ].join('\n');
    const result = await new Form26asTextRawAdapter().parse(
      input('FORM_26AS_RAW', 'TEXT', withSummary),
    );
    const facts = result.candidates.filter((candidate) =>
      candidate.factCode.startsWith('FORM26AS.TDS_ENTRY'),
    );
    expect(facts).toHaveLength(1);
    expect(facts[0]?.value).toMatchObject({ partyName: 'Synthetic FD Bank' });
  });
});

describe('raw official source test executor', () => {
  it('keeps candidate raw adapters distinct and never registers the synthetic Form 16 parser', () => {
    const production = createProductionExtractionExecutor();
    const codes = production.descriptors().map((item) => item.extractorCode);
    expect(codes).toContain(RAW_OFFICIAL_SOURCE_CODE);
    expect(codes).toContain(PORTAL_ORIGINAL_CODE);
    expect(codes).not.toContain('form16.synthetic');
  });

  it('routes FORM_26AS_RAW text/plain through the candidate adapter', async () => {
    const executor = createRawOfficialSourceTestExecutor();
    const result = await executor.execute({
      documentId: '00000000-0000-4000-8000-0000000000d1',
      caseId: '00000000-0000-4000-8000-0000000000c1',
      documentType: 'FORM_26AS_RAW',
      mimeType: 'text/plain',
      sha256: SHA,
      content: Buffer.from(SYNTHETIC_FORM26AS_TEXT),
    });
    expect(result.status).toBe('COMPLETED');
    expect(result.extractorName).toBe(RAW_OFFICIAL_SOURCE_CODE);
    expect(result.extractorVersion).toBe(RAW_OFFICIAL_SOURCE_VERSION);
    expect(
      result.candidates.some((candidate) => candidate.factCode.startsWith('FORM26AS.TDS_ENTRY')),
    ).toBe(true);
  });

  it('refuses to construct in production', () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(() => createRawOfficialSourceTestExecutor()).toThrow(/not available in production/);
    } finally {
      process.env.NODE_ENV = original;
    }
  });
});
