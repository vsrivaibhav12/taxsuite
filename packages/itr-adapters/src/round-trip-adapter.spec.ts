import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';
import { buildItr1Ay2026_27Draft } from './itr1-ay2026-27';
import { checkRoundTrip, type JsonValue } from './round-trip';

const ID = '00000000-0000-4000-8000-000000000001';

const computation: TaxComputationOutput = {
  caseId: ID,
  ruleRelease: {
    id: ID,
    releaseCode: 'ENGINE-TEST-NON-STATUTORY',
    framework: 'ACT_1961',
    engineCompatibility: '*',
    sourceManifestHash: 'x',
  },
  engineVersion: '0.1.0',
  computationMode: 'PREVIEW',
  snapshotId: ID,
  snapshotSha256: 'a'.repeat(64),
  disclaimer: 'NOT A TAX RESULT',
  selectedRegimeCode: 'NEW',
  incomeByHead: { SALARY: '1000000.00', OTHER_SOURCES: '20000.00' },
  grossTotalIncome: '1020000.00',
  deductionsAllowed: '0.00',
  totalIncome: '1020000.00',
  normalRateTax: '60000.00',
  specialRateTax: '0.00',
  rebate: '0.00',
  surcharge: '0.00',
  cess: '2400.00',
  interest: { status: 'MISSING_RULE', components: [] },
  trace: [],
  warnings: [],
  computedAt: '2026-11-23T00:00:00.000Z',
};

const input = { credits: [], facts: [] } as unknown as TaxCaseInput;

describe('round-trip invariant on a real ITR-1 draft', () => {
  const draft = buildItr1Ay2026_27Draft({ input, computation, engineeringRelease: true });
  const projection = draft.payload as JsonValue;

  it('exports and re-reads the draft without changing any value', () => {
    expect(checkRoundTrip(projection)).toEqual({
      identical: true,
      unrepresentable: [],
      differences: [],
    });
  });

  it('names the exact field when a re-imported file was edited', () => {
    const edited = JSON.stringify(projection).replace(
      '"TotalIncome":1020000',
      '"TotalIncome":1020001',
    );
    const report = checkRoundTrip(projection, edited);
    expect(report.identical).toBe(false);
    expect(report.differences).toEqual([
      {
        path: '/ITR/ITR1/ITR1_IncomeDeductions/TotalIncome',
        kind: 'CHANGED',
        before: '1020000',
        after: '1020001',
      },
    ]);
  });
});

describe('s.234F fee reaches the return from the engine (A-020)', () => {
  const withFee = (amount: string) =>
    buildItr1Ay2026_27Draft({
      input,
      computation: {
        ...computation,
        interest: {
          status: 'COMPUTED',
          total: amount,
          components: [
            {
              code: 'S234F',
              label: 'Fee',
              status: 'COMPUTED',
              amount,
              legalProvision: 'Income-tax Act, 1961 s.234F',
              sourceId: 'ITA1961',
              explanation: 'late',
            },
          ],
        },
      },
      engineeringRelease: true,
    });
  const feeAt = (payload: Record<string, unknown>) =>
    (
      payload as {
        ITR: { ITR1: { ITR1_TaxComputation: { IntrstPay?: { LateFilingFee234F?: number } } } };
      }
    ).ITR.ITR1.ITR1_TaxComputation.IntrstPay?.LateFilingFee234F;

  it('writes the computed fee instead of reporting a gap', () => {
    const draft = withFee('5000.00');
    expect(feeAt(draft.payload)).toBe(5000);
    expect(
      draft.mapping.some(
        (entry) => entry.path.endsWith('LateFilingFee234F') && entry.status === 'NO_SOURCE',
      ),
    ).toBe(false);
  });
});
