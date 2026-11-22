import { describe, expect, it } from 'vitest';
import type { TaxFact } from '@taxsuite/domain';
import { computeTaxCase, isFinalResult } from './compute';
import type { TaxEngineRequest } from './interfaces';
import { ComputationBlockedError } from './computation/blockers';
import { syntheticInput, syntheticRequest } from './computation/test-support';

const CONFIRMED_SNAPSHOT = syntheticRequest().snapshot;

function fact(status: TaxFact['status']): TaxFact {
  return {
    id: '00000000-0000-4000-8000-0000000000f9',
    caseId: '00000000-0000-4000-8000-0000000000c1',
    factCode: 'SALARY_TAXABLE',
    value: '1122600.00',
    status,
    provenance: {},
    version: 1,
  };
}

function blockedCodes(request: TaxEngineRequest): string[] {
  try {
    computeTaxCase(request);
  } catch (error) {
    if (error instanceof ComputationBlockedError) {
      return error.issues.map((issue) => issue.code);
    }
    throw error;
  }
  throw new Error('expected final computation to be blocked');
}

describe('R12 confirmed-data computation', () => {
  it('produces a final result from a confirmed case and confirmed snapshot', () => {
    const output = computeTaxCase(syntheticRequest());

    expect(output.computationMode).toBe('FINAL');
    expect(output.snapshotId).toBe(CONFIRMED_SNAPSHOT.id);
    expect(output.snapshotSha256).toBe(CONFIRMED_SNAPSHOT.sha256);
    expect(output.disclaimer).toBeUndefined();
    expect(isFinalResult(output)).toBe(true);
    expect(output.trace[0]?.lineCode).toBe('COMPUTATION.MODE');
    expect(output.trace[0]?.explanation).toContain(CONFIRMED_SNAPSHOT.sha256);
  });

  it('blocks a final result for an unconfirmed case', () => {
    const base = syntheticInput();
    const input = syntheticInput({ case: { ...base.case, status: 'DRAFT' } });
    expect(blockedCodes(syntheticRequest({ input }))).toContain('CASE_NOT_CONFIRMED');
  });

  it('blocks a final result when a fact is proposed', () => {
    const input = syntheticInput({ facts: [fact('PROPOSED')] });
    expect(blockedCodes(syntheticRequest({ input }))).toContain('FACT_NOT_CONFIRMED');
  });

  it('blocks a final result when a fact is disputed', () => {
    const input = syntheticInput({ facts: [fact('DISPUTED')] });
    expect(blockedCodes(syntheticRequest({ input }))).toContain('FACT_DISPUTED');
  });

  it('blocks a final result when a fact was rejected or superseded', () => {
    const input = syntheticInput({ facts: [fact('SUPERSEDED')] });
    expect(blockedCodes(syntheticRequest({ input }))).toContain('FACT_REJECTED_OR_SUPERSEDED');
  });

  it('blocks a final result from an unconfirmed snapshot', () => {
    const request = syntheticRequest({
      snapshot: { ...CONFIRMED_SNAPSHOT, confirmed: false },
    });
    expect(blockedCodes(request)).toContain('SNAPSHOT_NOT_CONFIRMED');
  });

  it('blocks a final result without a snapshot reference', () => {
    const request = { ...syntheticRequest() } as Partial<TaxEngineRequest>;
    delete request.snapshot;
    expect(blockedCodes(request as TaxEngineRequest)).toContain('SNAPSHOT_REQUIRED');
  });

  it('blocks a snapshot digest that is not a SHA-256 hex value', () => {
    const request = syntheticRequest({ snapshot: { ...CONFIRMED_SNAPSHOT, sha256: 'abc' } });
    expect(blockedCodes(request)).toContain('INVALID_SNAPSHOT_HASH');
  });

  it('blocks an unknown computation mode', () => {
    const request = syntheticRequest();
    const invalid = { ...request, mode: 'DRAFT' } as unknown as TaxEngineRequest;
    expect(blockedCodes(invalid)).toContain('INVALID_COMPUTATION_MODE');
  });

  it('blocks unresolved deduction evidence in a final result', () => {
    const deductions = syntheticInput().deductions.map((claim, index) =>
      index === 0 ? { ...claim, evidenceStatus: 'UNSUPPORTED' as const } : claim,
    );
    const input = syntheticInput({ deductions });
    expect(blockedCodes(syntheticRequest({ input }))).toContain('DEDUCTION_EVIDENCE_UNRESOLVED');
  });

  it('blocks an incomplete case instead of producing a final result', () => {
    const base = syntheticInput();
    const input = syntheticInput({
      case: { ...base.case, status: 'COLLECTING' },
      incomeItems: [],
      deductions: [],
      credits: [],
    });
    expect(blockedCodes(syntheticRequest({ input }))).toContain('CASE_NOT_CONFIRMED');
  });
});

describe('preview mode', () => {
  it('labels a provisional computation NOT A TAX RESULT and never treats it as final', () => {
    const base = syntheticInput();
    const deductions = base.deductions.map((claim, index) =>
      index === 0 ? { ...claim, evidenceStatus: 'NOT_REVIEWED' as const } : claim,
    );
    const input = syntheticInput({
      case: { ...base.case, status: 'DRAFT' },
      facts: [fact('PROPOSED'), fact('DISPUTED'), fact('SUPERSEDED')],
      deductions,
    });
    const output = computeTaxCase(
      syntheticRequest({
        input,
        mode: 'PREVIEW',
        snapshot: { ...CONFIRMED_SNAPSHOT, confirmed: false },
      }),
    );

    expect(output.computationMode).toBe('PREVIEW');
    expect(output.disclaimer).toBe('NOT A TAX RESULT');
    expect(isFinalResult(output)).toBe(false);
    expect(output.interest.status).toBe('MISSING_FACTS');
    expect('grossTaxLiability' in output).toBe(false);
    const warningCodes = output.warnings.map((warning) => warning.code);
    expect(warningCodes).toContain('INTEREST_UNVERIFIED');
    expect(warningCodes).toEqual(
      expect.arrayContaining([
        'PREVIEW_MODE',
        'PREVIEW_CASE_NOT_CONFIRMED',
        'PREVIEW_FACT_NOT_CONFIRMED',
        'PREVIEW_FACT_DISPUTED',
        'PREVIEW_FACT_REJECTED_OR_SUPERSEDED',
        'PREVIEW_DEDUCTION_EVIDENCE_UNRESOLVED',
      ]),
    );
    expect(output.trace[0]?.explanation).toContain('NOT A TAX RESULT');
  });

  it('cannot be turned into a final result by changing the mode field alone', () => {
    const preview = computeTaxCase(syntheticRequest({ mode: 'PREVIEW' }));
    const promoted = { ...preview, computationMode: 'FINAL' as const };
    expect(isFinalResult(promoted)).toBe(false);
  });
});
