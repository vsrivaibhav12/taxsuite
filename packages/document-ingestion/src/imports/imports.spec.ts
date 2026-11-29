import { describe, expect, it } from 'vitest';
import type { ExtractionRequest } from '@taxsuite/application';
import { createProductionExtractionExecutor } from '../factory';
import type { ExtractionInput } from '../index';
import { AisJsonExtractor } from './ais-json';
import { PAN_SHAPE, factFamily } from './common';
import { Form26asCsvExtractor, parseCsv } from './form26as-csv';
import { SYNTHETIC_FORM26AS_CSV, syntheticAis, syntheticPrefill } from './fixtures';
import { PrefillJsonExtractor } from './prefill-json';

const SHA = 'a'.repeat(64);

function input(format: ExtractionInput['format'], body: string | object): ExtractionInput {
  return {
    sourceDocumentId: '00000000-0000-4000-8000-0000000000d1',
    caseId: '00000000-0000-4000-8000-0000000000c1',
    documentType: format === 'CSV' ? 'FORM_26AS' : 'AIS',
    objectKey: '',
    sha256: SHA,
    mimeType: format === 'CSV' ? 'text/csv' : 'application/json',
    format,
    content: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

const ais = new AisJsonExtractor();
const form26as = new Form26asCsvExtractor();
const prefill = new PrefillJsonExtractor();

describe('AIS JSON import', () => {
  it('proposes one fact per record plus the source fact, with provenance', async () => {
    const result = await ais.extract(input('JSON', syntheticAis()));
    expect(result.status).toBe('COMPLETED');
    expect(result.candidates.map((fact) => factFamily(fact.factCode))).toEqual([
      'IMPORT.SOURCE',
      'AIS.TDS_ENTRY',
      'AIS.SALARY_ENTRY',
      'AIS.SAVINGS_INTEREST_ENTRY',
      'AIS.FD_INTEREST_ENTRY',
      'AIS.DIVIDEND_ENTRY',
    ]);
    const source = result.candidates[0]?.value as Record<string, unknown>;
    expect(source).toMatchObject({
      contract: 'taxsuite.ais.v1',
      formatVersion: 'v1',
      specStatus: 'TAXSUITE_CONTRACT_NOT_OFFICIAL_LAYOUT',
      retrievedOn: '2026-07-01',
      sha256: SHA,
      recordCount: 5,
    });
    const tds = result.candidates[1];
    expect(tds?.value).toMatchObject({
      source: 'AIS',
      recordType: 'TDS',
      partyTan: 'SYNE12345A',
      section: '192',
      amountPaid: '1500000.00',
      taxDeducted: '100000.00',
    });
    expect(tds?.provenance.locator).toMatchObject({
      jsonPointer: '/records/0',
      recordId: 'AIS-TDS-1',
    });
    expect(tds?.provenance.sourceDocumentId).toBe('00000000-0000-4000-8000-0000000000d1');
  });

  it('keeps reported and derived amounts separate and never substitutes one for the other', async () => {
    const result = await ais.extract(input('JSON', syntheticAis()));
    const fd = result.candidates.find(
      (fact) => factFamily(fact.factCode) === 'AIS.FD_INTEREST_ENTRY',
    );
    expect(fd?.value).toMatchObject({ reportedAmount: '30000.00', derivedAmount: '30000.00' });
    const interest = result.candidates.find(
      (fact) => factFamily(fact.factCode) === 'AIS.SAVINGS_INTEREST_ENTRY',
    );
    expect(interest?.value).not.toHaveProperty('derivedAmount');
  });

  it('records unknown fields as pointers only, never their values', async () => {
    const body = syntheticAis({ extra: { secret: 'do-not-echo' } });
    (body['records'] as Array<Record<string, unknown>>)[0]!['internalNote'] = 'do-not-echo';
    const result = await ais.extract(input('JSON', body));
    expect(result.status).toBe('COMPLETED');
    const source = result.candidates[0]?.value as {
      unknownFields: string[];
      unknownFieldCount: number;
    };
    expect(source.unknownFields).toEqual(['/extra', '/records/0/internalNote']);
    expect(JSON.stringify(result.candidates)).not.toContain('do-not-echo');
    expect(result.warnings.join(' ')).toContain('original file is retained');
  });

  it.each([
    ['an unknown contract version', { contract: 'taxsuite.ais.v2' }],
    ['a missing contract', { contract: undefined }],
    ['records that are not an array', { records: {} }],
    ['a missing source', { source: undefined }],
  ])('fails visibly with no facts for %s', async (_label, override) => {
    const result = await ais.extract(input('JSON', syntheticAis(override)));
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toEqual([]);
    expect(result.warnings[0]).toContain('Import rejected');
  });

  it.each([
    ['a non-decimal amount', (r: Record<string, unknown>) => (r['taxDeducted'] = '1,000')],
    ['a negative amount', (r: Record<string, unknown>) => (r['amountPaid'] = '-5.00')],
    [
      'a malformed TAN',
      (r: Record<string, unknown>) => (r['deductor'] = { name: 'X', tan: 'bad' }),
    ],
    ['an impossible date', (r: Record<string, unknown>) => (r['transactionDate'] = '2026-02-30')],
    ['an unknown record type', (r: Record<string, unknown>) => (r['recordType'] = 'RENT')],
    ['an unknown feedback status', (r: Record<string, unknown>) => (r['feedbackStatus'] = 'MAYBE')],
  ])('rejects %s in a record', async (_label, mutate) => {
    const body = syntheticAis();
    mutate((body['records'] as Array<Record<string, unknown>>)[0]!);
    const result = await ais.extract(input('JSON', body));
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toHaveLength(0);
  });

  it('refuses a PAN-shaped value and never copies one into a fact', async () => {
    const body = syntheticAis();
    (body['records'] as Array<Record<string, unknown>>)[2]!['payer'] = { name: 'ABCDE1234F' };
    const result = await ais.extract(input('JSON', body));
    expect(result.status).toBe('FAILED');
    expect(result.warnings[0]).toContain('PAN');
    const clean = await ais.extract(input('JSON', syntheticAis()));
    expect(JSON.stringify(clean.candidates)).not.toMatch(PAN_SHAPE);
  });

  it('rejects non-JSON content and the wrong declared format', async () => {
    expect((await ais.extract(input('JSON', 'not json'))).status).toBe('FAILED');
    expect((await ais.extract(input('CSV', '{}'))).status).toBe('FAILED');
  });
});

describe('record-unique fact codes', () => {
  it('gives distinct records distinct codes and identical records one shared code', async () => {
    const body = syntheticAis();
    const records = body['records'] as Array<Record<string, unknown>>;
    records.push({ ...records[0]! }); // the same TDS record listed twice
    const result = await ais.extract(input('JSON', body));
    const codes = result.candidates.map((fact) => fact.factCode);
    const tds = result.candidates.filter((fact) => factFamily(fact.factCode) === 'AIS.TDS_ENTRY');
    expect(tds).toHaveLength(2);
    // Same content (apart from its position) -> same code, so confirming one cannot double-count.
    expect(tds[0]?.factCode).toBe(tds[1]?.factCode);
    expect(new Set(codes).size).toBe(codes.length - 1);
    for (const code of codes) expect(code.length).toBeLessThanOrEqual(64);
    expect(codes.every((code) => /^[A-Za-z][A-Za-z0-9_.]{1,63}$/.test(code))).toBe(true);
  });

  it('keys the source fact by the file hash', async () => {
    const result = await ais.extract(input('JSON', syntheticAis()));
    expect(result.candidates[0]?.factCode).toBe(`IMPORT.SOURCE.${'a'.repeat(10)}`);
  });
});

describe('Form 26AS CSV import', () => {
  it('proposes one fact per row with the row number as provenance', async () => {
    const result = await form26as.extract(input('CSV', SYNTHETIC_FORM26AS_CSV));
    expect(result.status).toBe('COMPLETED');
    expect(result.candidates.map((fact) => factFamily(fact.factCode))).toEqual([
      'IMPORT.SOURCE',
      'FORM26AS.TDS_ENTRY',
      'FORM26AS.TDS_ENTRY',
    ]);
    expect(result.candidates[1]?.value).toMatchObject({
      source: 'FORM_26AS',
      partyTan: 'SYNE12345A',
      section: '192',
      taxDeducted: '100000.00',
      taxDeposited: '100000.00',
      bookingStatus: 'F',
    });
    expect(result.candidates[2]?.provenance.locator).toEqual({ row: 2 });
    expect(result.candidates[0]?.value).toMatchObject({
      contract: 'taxsuite.form26as.v1',
      origin: 'synthetic fixture (not a portal download)',
      assessmentYear: '2026-27',
      recordCount: 2,
    });
  });

  it('does not accept JSON, because Form 26AS has no official JSON export', async () => {
    const result = await form26as.extract(input('JSON', syntheticAis()));
    expect(result.status).toBe('FAILED');
    expect(result.warnings[0]).toContain('only CSV');
  });

  it('reads quoted names containing commas and quotes', async () => {
    const csv = SYNTHETIC_FORM26AS_CSV.replace('Synthetic FD Bank', '"Synthetic ""FD"", Bank Ltd"');
    const result = await form26as.extract(input('CSV', csv));
    expect(result.status).toBe('COMPLETED');
    expect(result.candidates[2]?.value).toMatchObject({ partyName: 'Synthetic "FD", Bank Ltd' });
    expect(parseCsv('a,"b,c"\r\n1,2')).toEqual([
      ['a', 'b,c'],
      ['1', '2'],
    ]);
  });

  it.each([
    ['an unsupported contract', SYNTHETIC_FORM26AS_CSV.replace('form26as.v1', 'form26as.v9')],
    ['a missing retrieval date', SYNTHETIC_FORM26AS_CSV.replace('#retrievedOn=2026-07-01\n', '')],
    [
      'a missing column',
      SYNTHETIC_FORM26AS_CSV.replace(',bookingStatus', '').replace(/,F\n/g, '\n'),
    ],
    [
      'a short row',
      SYNTHETIC_FORM26AS_CSV.replace('1500000.00,100000.00,100000.00,2026-03-31,F', '1500000.00'),
    ],
    ['a bad amount', SYNTHETIC_FORM26AS_CSV.replace('100000.00,100000.00', '1e5,100000.00')],
    ['a bad TAN', SYNTHETIC_FORM26AS_CSV.replace('SYNE12345A', 'nope')],
    ['a bad date', SYNTHETIC_FORM26AS_CSV.replace('2026-03-31', '31/03/2026')],
    [
      'an unclosed quote',
      SYNTHETIC_FORM26AS_CSV.replace('Synthetic Employer Pvt Ltd', '"Synthetic Employer'),
    ],
  ])('fails visibly with no facts for %s', async (_label, csv) => {
    const result = await form26as.extract(input('CSV', csv));
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toEqual([]);
  });

  it('records unknown columns as pointers and rejects a PAN-shaped value', async () => {
    const withColumn = SYNTHETIC_FORM26AS_CSV.replace('bookingStatus', 'bookingStatus,remarks')
      .replace(',F\n194A', ',F,secret-note\n194A')
      .replace('2026-02-28,F', '2026-02-28,F,secret-note');
    const result = await form26as.extract(input('CSV', withColumn));
    expect(result.status).toBe('COMPLETED');
    expect(result.candidates[0]?.value).toMatchObject({ unknownFields: ['#column/remarks'] });
    expect(JSON.stringify(result.candidates)).not.toContain('secret-note');

    const pan = SYNTHETIC_FORM26AS_CSV.replace('Synthetic FD Bank', 'ABCDE1234F');
    expect((await form26as.extract(input('CSV', pan))).status).toBe('FAILED');
  });
});

describe('taxpayer prefill JSON import', () => {
  it('proposes only the identity-level profile fields', async () => {
    const result = await prefill.extract(input('JSON', syntheticPrefill()));
    expect(result.status).toBe('COMPLETED');
    expect(result.candidates.map((fact) => [factFamily(fact.factCode), fact.value])).toEqual([
      [
        'IMPORT.SOURCE',
        expect.objectContaining({ contract: 'taxsuite.prefill.v1', recordCount: 5 }),
      ],
      ['PREFILL.NAME', 'Synthetic Taxpayer'],
      ['PREFILL.RESIDENTIAL_STATUS', 'RESIDENT'],
      ['PREFILL.IDENTITY_CATEGORY', 'INDIVIDUAL'],
      ['PREFILL.CITIZENSHIP', 'Indian'],
      ['PREFILL.ASSESSMENT_YEAR', '2026-27'],
    ]);
  });

  it('does not read a PAN, date of birth or address, and reports them as unread', async () => {
    const body = syntheticPrefill();
    Object.assign(body['profile'] as object, {
      dateOfBirth: '1990-01-01',
      address: 'secret street',
    });
    const result = await prefill.extract(input('JSON', body));
    expect(result.status).toBe('COMPLETED');
    expect(JSON.stringify(result.candidates)).not.toContain('secret street');
    expect(JSON.stringify(result.candidates)).not.toContain('1990-01-01');
    expect(result.candidates[0]?.value).toMatchObject({
      unknownFields: ['/profile/dateOfBirth', '/profile/address'],
    });
  });

  it.each([
    ['a missing name', (p: Record<string, unknown>) => delete p['name']],
    [
      'an unknown residential status',
      (p: Record<string, unknown>) => (p['residentialStatus'] = 'MAYBE'),
    ],
    ['a PAN-shaped name', (p: Record<string, unknown>) => (p['name'] = 'ABCDE1234F')],
  ])('rejects %s', async (_label, mutate) => {
    const body = syntheticPrefill();
    mutate(body['profile'] as Record<string, unknown>);
    const result = await prefill.extract(input('JSON', body));
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toEqual([]);
  });

  it('rejects an unsupported contract version', async () => {
    const result = await prefill.extract(
      input('JSON', syntheticPrefill({ contract: 'taxsuite.prefill.v2' })),
    );
    expect(result.status).toBe('FAILED');
  });
});

describe('production registration', () => {
  const executor = createProductionExtractionExecutor();
  const request = (
    documentType: string,
    mimeType: string,
    body: string | object,
  ): ExtractionRequest =>
    ({
      documentId: '00000000-0000-4000-8000-0000000000d1',
      caseId: '00000000-0000-4000-8000-0000000000c1',
      documentType,
      mimeType,
      sha256: SHA,
      content: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
    }) as unknown as ExtractionRequest;

  it('lists contract, candidate raw and evidence-only adapters beside the Form 16 PDF parser', () => {
    expect(
      executor
        .descriptors()
        .map((item) => item.extractorCode)
        .sort(),
    ).toEqual([
      'ais.json',
      'form16.pdf',
      'form26as.csv',
      'portal.original',
      'prefill.json',
      'raw.official.source',
    ]);
    const contractCodes = new Set(['ais.json', 'form26as.csv', 'prefill.json']);
    for (const descriptor of executor
      .descriptors()
      .filter((item) => contractCodes.has(item.extractorCode))) {
      expect(descriptor.limitations.join(' ')).toContain('TAXSUITE_CONTRACT_NOT_OFFICIAL_LAYOUT');
    }
  });

  it('routes each document type and format to its adapter', async () => {
    const a = await executor.execute(request('AIS', 'application/json', syntheticAis()));
    expect(a).toMatchObject({ status: 'COMPLETED', extractorName: 'ais.json' });
    const b = await executor.execute(request('FORM_26AS', 'text/csv', SYNTHETIC_FORM26AS_CSV));
    expect(b).toMatchObject({ status: 'COMPLETED', extractorName: 'form26as.csv' });
    const c = await executor.execute(
      request('TAXPAYER_PREFILL', 'application/json', syntheticPrefill()),
    );
    expect(c).toMatchObject({ status: 'COMPLETED', extractorName: 'prefill.json' });
  });

  it('still refuses formats with no registered adapter', async () => {
    for (const [type, mime] of [
      ['FORM_26AS', 'application/json'],
      ['AIS', 'application/pdf'],
      ['FORM_16', 'application/json'],
    ] as const) {
      const outcome = await executor.execute(request(type, mime, '{}'));
      expect(outcome.status).toBe('FAILED');
      expect(outcome.candidates).toEqual([]);
    }
  });
});

describe('declared identity for the association guard', () => {
  const buffer = (value: unknown) => Buffer.from(JSON.stringify(value));
  const input = (content: Buffer, format: 'JSON' | 'CSV') => ({
    sourceDocumentId: '00000000-0000-4000-8000-000000000001',
    caseId: '00000000-0000-4000-8000-000000000002',
    documentType: format === 'JSON' ? 'AIS' : 'FORM_26AS',
    objectKey: '',
    sha256: 'a'.repeat(64),
    mimeType: format === 'JSON' ? 'application/json' : 'text/csv',
    format,
    content,
  });

  it('surfaces the declared PAN and year transiently, never in a fact or warning', async () => {
    const ais = syntheticAis();
    ais['source'] = { ...(ais['source'] as object), taxpayerPan: 'KLMNP4321Q' };
    const result = await new AisJsonExtractor().extract(input(buffer(ais), 'JSON'));
    expect(result.status).toBe('COMPLETED');
    expect(result.declaredIdentity).toEqual({
      pan: 'KLMNP4321Q',
      assessmentYears: ['2026-27'],
      structured: true,
    });
    expect(JSON.stringify([result.candidates, result.warnings])).not.toContain('KLMNP4321Q');
  });

  it('surfaces a Form 26AS #assessmentYear, and declares none when the comment is absent', async () => {
    const csv = SYNTHETIC_FORM26AS_CSV.replace(
      '#assessmentYear=2026-27',
      '#assessmentYear=2025-26',
    );
    const declared = await new Form26asCsvExtractor().extract(input(Buffer.from(csv), 'CSV'));
    expect(declared.declaredIdentity?.assessmentYears).toEqual(['2025-26']);
    const bare = SYNTHETIC_FORM26AS_CSV.split('\n')
      .filter((line) => !line.startsWith('#assessmentYear'))
      .join('\n');
    const undeclared = await new Form26asCsvExtractor().extract(input(Buffer.from(bare), 'CSV'));
    expect(undeclared.declaredIdentity?.assessmentYears).toEqual([]);
  });

  it('reads the Form 26AS #taxpayerPan comment and the prefill profile year', async () => {
    const csv = SYNTHETIC_FORM26AS_CSV.replace('#origin=', '#taxpayerPan=KLMNP4321Q\n#origin=');
    const form = await new Form26asCsvExtractor().extract(input(Buffer.from(csv), 'CSV'));
    expect(form.declaredIdentity?.pan).toBe('KLMNP4321Q');
    expect(JSON.stringify(form.candidates)).not.toContain('KLMNP4321Q');
    const prefill = await new PrefillJsonExtractor().extract(
      input(
        buffer(
          syntheticPrefill({
            profile: { name: 'Synthetic Taxpayer', assessmentYear: '2025-26' },
          }),
        ),
        'JSON',
      ),
    );
    expect(prefill.declaredIdentity?.assessmentYears).toEqual(['2026-27', '2025-26']);
  });

  it('rejects a malformed declared PAN without echoing it', async () => {
    const ais = syntheticAis();
    ais['source'] = { ...(ais['source'] as object), taxpayerPan: 'NOT-A-PAN-123' };
    const result = await new AisJsonExtractor().extract(input(buffer(ais), 'JSON'));
    expect(result.status).toBe('FAILED');
    expect(result.warnings.join(' ')).toContain('not a valid PAN');
    expect(result.warnings.join(' ')).not.toContain('NOT-A-PAN-123');
  });
});
