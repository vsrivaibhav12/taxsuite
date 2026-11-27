import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { CANDIDATE_ITR1_SCHEMA_V1_1, Draft04StructuralValidator } from '@taxsuite/validation';
import { describe, expect, it } from 'vitest';
import { buildItr1Ay2026_27Draft } from './itr1-ay2026-27';

const ID = '00000000-0000-4000-8000-000000000001';

function computation(overrides: Partial<TaxComputationOutput> = {}): TaxComputationOutput {
  return {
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
    trace: [
      {
        lineCode: 'SALARY.GROSS',
        label: 'Gross',
        amount: '1075000.00',
        sourceFactIds: [],
        explanation: '',
        sequence: 1,
      },
    ],
    warnings: [],
    computedAt: '2026-11-23T00:00:00.000Z',
    ...overrides,
  };
}

const input = { credits: [], facts: [] } as unknown as TaxCaseInput;

function at(payload: unknown, pointer: string): unknown {
  return pointer
    .split('/')
    .filter(Boolean)
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], payload);
}

describe('ITR-1 AY 2026-27 candidate adapter', () => {
  it('maps whole-rupee computed values and constants', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation: computation(),
      engineeringRelease: true,
    });
    expect(at(draft.payload, '/ITR/ITR1/Form_ITR1/FormName')).toBe('ITR-1');
    expect(at(draft.payload, '/ITR/ITR1/ITR1_IncomeDeductions/IncomeFromSal')).toBe(1000000);
    expect(at(draft.payload, '/ITR/ITR1/ITR1_IncomeDeductions/TotalIncome')).toBe(1020000);
    expect(at(draft.payload, '/ITR/ITR1/ITR1_TaxComputation/EducationCess')).toBe(2400);
    expect(at(draft.payload, '/ITR/ITR1/FilingStatus/OptOutNewTaxRegime')).toBe('N');
    expect(draft.engineeringOnly).toBe(true);
  });

  it('never rounds paise and reports the gap instead', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation: computation({ cess: '2400.40' }),
      engineeringRelease: true,
    });
    expect(at(draft.payload, '/ITR/ITR1/ITR1_TaxComputation/EducationCess')).toBeUndefined();
    expect(draft.mapping).toContainEqual(
      expect.objectContaining({
        path: '/ITR/ITR1/ITR1_TaxComputation/EducationCess',
        status: 'ROUNDING_POLICY_REQUIRED',
      }),
    );
  });

  it('never writes a missing interest or liability figure as zero', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation: computation(),
      engineeringRelease: true,
    });
    expect(at(draft.payload, '/ITR/ITR1/ITR1_TaxComputation/IntrstPay')).toBeUndefined();
    expect(at(draft.payload, '/ITR/ITR1/ITR1_TaxComputation/GrossTaxLiability')).toBeUndefined();
    expect(at(draft.payload, '/ITR/ITR1/Refund/RefundDue')).toBeUndefined();
  });

  it('writes payable and refund as separate non-negative amounts', () => {
    const payable = buildItr1Ay2026_27Draft({
      input,
      computation: computation({ netPayableOrRefund: '500.00', taxCreditsAllowed: '0.00' }),
      engineeringRelease: true,
    });
    expect(at(payable.payload, '/ITR/ITR1/TaxPaid/BalTaxPayable')).toBe(500);
    expect(at(payable.payload, '/ITR/ITR1/Refund/RefundDue')).toBe(0);
    const refund = buildItr1Ay2026_27Draft({
      input,
      computation: computation({ netPayableOrRefund: '-700.00', taxCreditsAllowed: '0.00' }),
      engineeringRelease: true,
    });
    expect(at(refund.payload, '/ITR/ITR1/TaxPaid/BalTaxPayable')).toBe(0);
    expect(at(refund.payload, '/ITR/ITR1/Refund/RefundDue')).toBe(700);
  });

  it('reports a credit type with no ITR-1 head instead of dropping it', () => {
    const withForeign = {
      facts: [],
      credits: [{ id: ID, creditType: 'FOREIGN_TAX_CREDIT', amountClaimed: '10.00', details: {} }],
    } as unknown as TaxCaseInput;
    const draft = buildItr1Ay2026_27Draft({
      input: withForeign,
      computation: computation({ taxCreditsAllowed: '10.00' }),
      engineeringRelease: true,
    });
    expect(draft.mapping).toContainEqual(
      expect.objectContaining({
        path: '/ITR/ITR1/TaxPaid/TaxesPaid',
        status: 'SOURCE_NOT_ASSERTED',
      }),
    );
  });

  it('is deterministic', () => {
    const request = { input, computation: computation(), engineeringRelease: true };
    expect(JSON.stringify(buildItr1Ay2026_27Draft(request))).toBe(
      JSON.stringify(buildItr1Ay2026_27Draft(request)),
    );
  });

  it('leaves the identity sections incomplete so the pinned schema flags them', () => {
    const schemaPath = path.resolve(
      __dirname,
      '../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1',
      CANDIDATE_ITR1_SCHEMA_V1_1.schemaFileName,
    );
    const validator = new Draft04StructuralValidator(
      { pin: CANDIDATE_ITR1_SCHEMA_V1_1, schemaBytes: readFileSync(schemaPath) },
      { allowCandidate: true },
    );
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation: computation(),
      engineeringRelease: true,
    });
    const result = validator.validate(draft.payload);
    expect(result.passed).toBe(false);
    const paths = result.issues.map((issue) => issue.path);
    expect(paths).toContain('/ITR/ITR1');
    // No schema error is reported against a value the adapter did write.
    const typeErrors = result.issues.filter((issue) => issue.code === 'SCHEMA_TYPE');
    expect(typeErrors).toEqual([]);
  });
});

describe('ITR-1 AY 2026-27 adapter, statutory-release mapping', () => {
  it('derives the s.16 deduction, net salary, gross tax before interest and section 89', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation: computation({
        selectedRegimeDetail: {
          salaryGross: '1075000.00',
          standardDeduction: '75000.00',
          professionalTax: '0.00',
          deductionsAllowedByCode: {},
          deductionsClaimedByCode: {},
          presumptive: { lines: [], income: '0.00' },
          houseProperty: {
            properties: [],
            incomeBeforeSetOff: '0.00',
            broughtForwardSetOff: '0.00',
            lossSetOffAgainstOtherHeads: '0.00',
            lossCarriedForward: '0.00',
            contribution: '0.00',
          },
        },
        grossTaxLiability: '66100.00',
        interest: {
          status: 'COMPUTED',
          total: '3700.00',
          components: [],
        },
      }),
      engineeringRelease: false,
      wholeRupeeRounding: true,
    });
    expect(at(draft.payload, '/ITR/ITR1/ITR1_IncomeDeductions/DeductionUs16')).toBe(75000);
    expect(at(draft.payload, '/ITR/ITR1/ITR1_IncomeDeductions/NetSalary')).toBe(1075000);
    expect(at(draft.payload, '/ITR/ITR1/ITR1_TaxComputation/GrossTaxLiability')).toBe(62400);
    expect(at(draft.payload, '/ITR/ITR1/ITR1_TaxComputation/Section89')).toBe(0);
  });

  it('rounds a paise-bearing value half-up to whole rupees when asked, and says so', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation: computation({ cess: '2400.50' }),
      engineeringRelease: false,
      wholeRupeeRounding: true,
    });
    expect(at(draft.payload, '/ITR/ITR1/ITR1_TaxComputation/EducationCess')).toBe(2401);
    expect(draft.mapping).toContainEqual(
      expect.objectContaining({
        path: '/ITR/ITR1/ITR1_TaxComputation/EducationCess',
        status: 'MAPPED_DIRECT',
        note: expect.stringContaining('A-018'),
      }),
    );
  });
});
