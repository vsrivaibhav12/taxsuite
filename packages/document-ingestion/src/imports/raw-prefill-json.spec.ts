import { describe, expect, it } from 'vitest';
import { createRawOfficialSourceTestExecutor } from '../factory';
import type { ExtractionInput } from '../index';
import { SYNTHETIC_PREFILL_OFFICIAL_JSON } from './fixtures';
import { PrefillJsonRawAdapter } from './raw-prefill-json';
import { RawLayoutRegistry, RawOfficialSourceExtractor } from './raw-official-source';

const SHA = 'e'.repeat(64);

function input(body: unknown): ExtractionInput {
  return {
    sourceDocumentId: '00000000-0000-4000-8000-0000000000d1',
    caseId: '00000000-0000-4000-8000-0000000000c1',
    documentType: 'TAXPAYER_PREFILL_RAW',
    objectKey: '',
    sha256: SHA,
    mimeType: 'application/json',
    format: 'JSON',
    content: Buffer.from(JSON.stringify(body)),
  };
}

describe('taxpayer prefill JSON raw candidate adapter', () => {
  it('recognises a prefill JSON shape', () => {
    expect(new PrefillJsonRawAdapter().canParse(input(SYNTHETIC_PREFILL_OFFICIAL_JSON))).toBe(true);
    expect(new PrefillJsonRawAdapter().canParse(input({ notPrefill: true }))).toBe(false);
    expect(new PrefillJsonRawAdapter().canParse(input('not json'))).toBe(false);
  });

  it('proposes only identity-level profile facts and records unknown sections', async () => {
    const result = await new PrefillJsonRawAdapter().parse(input(SYNTHETIC_PREFILL_OFFICIAL_JSON));
    expect(result.status).toBe('COMPLETED');
    const facts = result.candidates.filter(
      (candidate) => !candidate.factCode.startsWith('IMPORT.SOURCE'),
    );
    expect(facts.map((fact) => [fact.factCode, fact.value])).toEqual([
      ['PREFILL.NAME', 'Synthetic Taxpayer'],
      ['PREFILL.RESIDENTIAL_STATUS', 'RESIDENT'],
      ['PREFILL.IDENTITY_CATEGORY', 'INDIVIDUAL'],
      ['PREFILL.CITIZENSHIP', 'Indian'],
      ['PREFILL.ASSESSMENT_YEAR', '2026-27'],
    ]);

    const source = result.candidates.find((candidate) =>
      candidate.factCode.startsWith('IMPORT.SOURCE'),
    );
    expect(source?.value).toMatchObject({
      contract: 'taxsuite.raw.prefill.json.v1-candidate',
      specStatus: 'CANDIDATE_NOT_OFFICIAL_LAYOUT',
      recordCount: 5,
      unknownFieldCount: 2,
    });
    expect(JSON.stringify(source?.value)).toContain('/address');
    expect(JSON.stringify(source?.value)).toContain('/bankDetails');
    expect(JSON.stringify(result.candidates)).not.toContain('do-not-read');
  });

  it('rejects an invalid residential status', async () => {
    const bad = { profile: { name: 'X', residentialStatus: 'MAYBE' } };
    const registry = new RawLayoutRegistry();
    registry.register(new PrefillJsonRawAdapter());
    const extractor = new RawOfficialSourceExtractor(registry);
    const result = await extractor.extract(input(bad));
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toEqual([]);
  });

  it('routes through the test executor', async () => {
    const executor = createRawOfficialSourceTestExecutor();
    const result = await executor.execute({
      documentId: '00000000-0000-4000-8000-0000000000d1',
      caseId: '00000000-0000-4000-8000-0000000000c1',
      documentType: 'TAXPAYER_PREFILL_RAW',
      mimeType: 'application/json',
      sha256: SHA,
      content: Buffer.from(JSON.stringify(SYNTHETIC_PREFILL_OFFICIAL_JSON)),
    });
    expect(result.status).toBe('COMPLETED');
    expect(result.candidates.some((candidate) => candidate.factCode.startsWith('PREFILL.'))).toBe(
      true,
    );
  });
});
