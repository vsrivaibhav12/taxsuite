import { describe, expect, it } from 'vitest';
import { createRawOfficialSourceTestExecutor } from '../factory';
import type { ExtractionInput } from '../index';
import { SYNTHETIC_AIS_OFFICIAL_JSON } from './fixtures';
import { AisJsonRawAdapter } from './raw-ais-json';
import { RawLayoutRegistry, RawOfficialSourceExtractor } from './raw-official-source';

const SHA = 'd'.repeat(64);

function input(body: unknown): ExtractionInput {
  return {
    sourceDocumentId: '00000000-0000-4000-8000-0000000000d1',
    caseId: '00000000-0000-4000-8000-0000000000c1',
    documentType: 'AIS_RAW',
    objectKey: '',
    sha256: SHA,
    mimeType: 'application/json',
    format: 'JSON',
    content: Buffer.from(JSON.stringify(body)),
  };
}

describe('AIS JSON raw candidate adapter', () => {
  it('recognises the official partB shape', () => {
    expect(new AisJsonRawAdapter().canParse(input(SYNTHETIC_AIS_OFFICIAL_JSON))).toBe(true);
    expect(new AisJsonRawAdapter().canParse(input({ notAis: true }))).toBe(false);
    expect(new AisJsonRawAdapter().canParse(input('not json'))).toBe(false);
  });

  it('proposes salary, TDS and interest facts with payer from L2', async () => {
    const result = await new AisJsonRawAdapter().parse(input(SYNTHETIC_AIS_OFFICIAL_JSON));
    expect(result.status).toBe('COMPLETED');
    const facts = result.candidates.filter(
      (candidate) => !candidate.factCode.startsWith('IMPORT.SOURCE'),
    );
    expect(facts).toHaveLength(3);
    expect(facts.map((fact) => (fact.value as Record<string, unknown>)['recordType'])).toEqual([
      'SALARY',
      'TDS',
      'SAVINGS_INTEREST',
    ]);

    const tds = facts.find(
      (fact) => (fact.value as Record<string, unknown>)['recordType'] === 'TDS',
    );
    expect(tds?.value).toMatchObject({
      source: 'AIS',
      recordType: 'TDS',
      partyName: 'Synthetic Employer Pvt Ltd',
      partyTan: 'SYNE12345A',
      section: '192',
      amountPaid: '1500000.00',
      taxDeducted: '100000.00',
    });

    const salary = facts.find(
      (fact) => (fact.value as Record<string, unknown>)['recordType'] === 'SALARY',
    );
    expect(salary?.value).toMatchObject({
      source: 'AIS',
      recordType: 'SALARY',
      partyName: 'Synthetic Employer Pvt Ltd',
      partyTan: 'SYNE12345A',
      reportedAmount: '1500000.00',
    });

    const interest = facts.find(
      (fact) => (fact.value as Record<string, unknown>)['recordType'] === 'SAVINGS_INTEREST',
    );
    expect(interest?.value).toMatchObject({
      source: 'AIS',
      recordType: 'SAVINGS_INTEREST',
      partyName: 'Synthetic Savings Bank',
      reportedAmount: '12500.00',
    });

    const source = result.candidates.find((candidate) =>
      candidate.factCode.startsWith('IMPORT.SOURCE'),
    );
    expect(source?.value).toMatchObject({
      contract: 'taxsuite.raw.ais.json.itrwala.v1-candidate',
      specStatus: 'CANDIDATE_NOT_OFFICIAL_LAYOUT',
      recordCount: 3,
      unknownFieldCount: 1,
    });
  });

  it('skips inactive rows and warns about unrecognised tables', async () => {
    const result = await new AisJsonRawAdapter().parse(input(SYNTHETIC_AIS_OFFICIAL_JSON));
    const facts = result.candidates.filter(
      (candidate) => !candidate.factCode.startsWith('IMPORT.SOURCE'),
    );
    const has194a = facts.some(
      (fact) => (fact.value as Record<string, unknown>)['section'] === '194A',
    );
    expect(has194a).toBe(false);
    const source = result.candidates.find((candidate) =>
      candidate.factCode.startsWith('IMPORT.SOURCE'),
    );
    expect((source?.value as Record<string, unknown>)['unknownFieldCount']).toBe(1);
    expect(JSON.stringify(source?.value)).toContain('Some Unsupported Table');
  });

  it('fails closed when the file is not the expected AIS shape', async () => {
    const registry = new RawLayoutRegistry();
    registry.register(new AisJsonRawAdapter());
    const extractor = new RawOfficialSourceExtractor(registry);
    const result = await extractor.extract(input({ unrelated: true }));
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toEqual([]);
  });

  it('routes through the test executor', async () => {
    const executor = createRawOfficialSourceTestExecutor();
    const result = await executor.execute({
      documentId: '00000000-0000-4000-8000-0000000000d1',
      caseId: '00000000-0000-4000-8000-0000000000c1',
      documentType: 'AIS_RAW',
      mimeType: 'application/json',
      sha256: SHA,
      content: Buffer.from(JSON.stringify(SYNTHETIC_AIS_OFFICIAL_JSON)),
    });
    expect(result.status).toBe('COMPLETED');
    expect(result.candidates.some((candidate) => candidate.factCode.startsWith('AIS.'))).toBe(true);
  });
});
