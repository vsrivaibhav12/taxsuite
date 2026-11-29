import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CANDIDATE_ITR1_SCHEMA_V1_1, Draft04StructuralValidator } from '@taxsuite/validation';
import { computeTaxCase, createAy202627Bundle } from '@taxsuite/tax-engine';
import type { TaxCaseInput } from '@taxsuite/domain';
import {
  buildItr1Ay2026_27Draft,
  checkPortalRules,
  classifyDraftIssues,
  type Itr1IdentityInput,
} from './index';

/**
 * End to end on engineering data: engine (release ACT1961.AY2026-27.R1) to adapter to the
 * official ITR-1 V1.1 schema. A pass proves structure only; amounts are owner-unverified.
 */
const identity: Itr1IdentityInput = {
  pan: 'ABCDE1234F',
  legalName: 'Sharma',
  email: 'asha@example.test',
  mobile: '+91 98765 43210',
  representativeAssessee: false,
  identity: {
    firstName: 'Asha',
    surnameOrOrgName: 'Sharma',
    dateOfBirth: '1985-04-12',
    fatherName: 'Ravi Sharma',
    employerCategory: 'OTH',
    address: {
      residenceNo: '12',
      localityOrArea: 'MG Road',
      cityOrTownOrDistrict: 'Bengaluru',
      stateCode: '15',
      countryCode: '91',
      pinCode: '560001',
    },
    mobileCountryCode: '91',
    bankAccounts: [
      {
        ifscCode: 'HDFC0001234',
        bankName: 'Example Bank',
        accountNo: '123456789012',
        accountType: 'SB',
        useForRefund: true,
      },
    ],
  },
};

// Compiling the official schema is the slow step, so each spec file builds the validator once.
let cachedValidator: Draft04StructuralValidator | undefined;
function validator(): Draft04StructuralValidator {
  cachedValidator ??= buildValidator();
  return cachedValidator;
}

function buildValidator(): Draft04StructuralValidator {
  const bytes = readFileSync(
    path.resolve(
      __dirname,
      '../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1',
      CANDIDATE_ITR1_SCHEMA_V1_1.schemaFileName,
    ),
  );
  return new Draft04StructuralValidator(
    { pin: CANDIDATE_ITR1_SCHEMA_V1_1, schemaBytes: bytes },
    { allowCandidate: true },
  );
}

const CASE_ID = '00000000-0000-4000-8000-0000000000c1';

function caseInput(salary = '1200000.00'): TaxCaseInput {
  const fact = (id: string, factCode: string, value: string) => ({
    id,
    caseId: CASE_ID,
    factCode,
    value,
    status: 'CONFIRMED' as const,
    provenance: {},
    version: 1,
  });
  return {
    case: {
      id: CASE_ID,
      firmId: '00000000-0000-4000-8000-0000000000f1',
      clientId: '00000000-0000-4000-8000-0000000000a1',
      taxPeriod: {
        id: '00000000-0000-4000-8000-0000000000b1',
        framework: 'ACT_1961',
        periodKind: 'FINANCIAL_YEAR',
        periodCode: 'FY2025-26',
        periodStart: '2025-04-01',
        periodEnd: '2026-03-31',
        assessmentYearLabel: 'AY 2026-27',
      },
      purpose: 'ORIGINAL',
      status: 'READY_FOR_REVIEW',
      version: 1,
    },
    facts: [
      fact('00000000-0000-4000-8000-0000000000a2', 'ITR_DUE_DATE', '2026-07-31'),
      fact('00000000-0000-4000-8000-0000000000a3', 'ITR_FILING_DATE', '2026-07-31'),
    ],
    incomeItems: [
      {
        id: '00000000-0000-4000-8000-0000000000e1',
        headCode: 'SALARY',
        sourceName: 'Employer A',
        grossAmount: salary,
        exemptAmount: '0.00',
        currencyCode: 'INR',
        details: { employerName: 'Employer A', professionalTax: '2400.00' },
      },
      {
        id: '00000000-0000-4000-8000-0000000000e2',
        headCode: 'OTHER_SOURCES',
        subheadCode: 'BANK_INTEREST',
        sourceName: 'Bank',
        grossAmount: '50000.00',
        exemptAmount: '0.00',
        currencyCode: 'INR',
        details: {},
      },
    ],
    capitalTransactions: [],
    deductions: [],
    credits: [
      {
        id: '00000000-0000-4000-8000-0000000000d1',
        creditType: 'TDS',
        amountClaimed: '100000.00',
        details: {},
      },
    ],
    losses: [],
    elections: [],
    accountingSnapshotRefs: [],
  } as unknown as TaxCaseInput;
}

function withItems(input: TaxCaseInput, extraItems: unknown[]): TaxCaseInput {
  return {
    ...input,
    incomeItems: [...input.incomeItems, ...(extraItems as never[])],
  } as TaxCaseInput;
}

function build(withSoftware: boolean, salary?: string, extraItems: unknown[] = []) {
  const input = withItems(caseInput(salary), extraItems);
  const request = {
    input,
    rules: createAy202627Bundle(),
    engineVersion: '0.1.0',
    computedAt: '2026-06-01T10:00:00Z',
    mode: 'FINAL' as const,
    snapshot: {
      id: '00000000-0000-4000-8000-0000000000f2',
      sha256: 'a'.repeat(64),
      confirmed: true,
    },
  };
  const computation = computeTaxCase(request);
  const draft = buildItr1Ay2026_27Draft({
    input: request.input,
    computation,
    engineeringRelease: false,
    wholeRupeeRounding: true,
    identity,
    ...(withSoftware
      ? {
          softwareIdentity: {
            swVersionNo: '1.0',
            swCreatedBy: 'SW00000000',
            jsonCreatedBy: 'SW00000000',
            intermediaryCity: 'Bengaluru',
            jsonCreationDate: '2026-11-27',
          },
        }
      : {}),
  });
  return {
    draft,
    issues: classifyDraftIssues(validator().validate(draft.payload).issues, draft.mapping),
  };
}

describe('ITR-1 AY 2026-27: engine to adapter to official schema', () => {
  it('produces a payload that passes the official V1.1 schema when a software identity is configured', () => {
    const { draft, issues } = build(true);
    expect(issues).toEqual([]);
    expect(draft.mapping.filter((entry) => !entry.status.startsWith('MAPPED'))).toEqual([]);
  });

  it('satisfies the portal Category A arithmetic rules exactly', () => {
    const { draft } = build(true);
    expect(checkPortalRules(draft.payload)).toEqual([]);
  });

  it('keeps the portal arithmetic exact when rounding changes the figures (odd-rupee salary)', () => {
    const { draft } = build(true, '1500007.00');
    expect(checkPortalRules(draft.payload)).toEqual([]);
  });

  it('carries the applied-regime section 16 and Chapter VI-A figures', () => {
    const { draft } = build(true);
    const at = (pointer: string): unknown =>
      pointer
        .split('/')
        .filter(Boolean)
        .reduce<unknown>(
          (node, key) => (node as Record<string, unknown> | undefined)?.[key],
          draft.payload,
        );
    // New regime: standard deduction 75,000 (not the old 50,000) and no professional tax.
    expect(at('/ITR/ITR1/ITR1_IncomeDeductions/DeductionUs16ia')).toBe(75000);
    expect(at('/ITR/ITR1/ITR1_IncomeDeductions/DeductionUs16')).toBe(75000);
    expect(at('/ITR/ITR1/FilingStatus/ReturnFileSec')).toBe(11);
  });

  it('leaves only CreationInfo missing when no software identity is configured', () => {
    const { issues } = build(false);
    expect(issues.map((issue) => issue.pointer)).toEqual(['/ITR/ITR1/CreationInfo']);
  });
});

const letOut = (details: Record<string, unknown> = {}) => ({
  id: '00000000-0000-4000-8000-0000000000e9',
  headCode: 'HOUSE_PROPERTY',
  sourceName: 'Flat in Pune',
  grossAmount: '360000.00',
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details: {
    propertyType: 'LET_OUT',
    localTaxes: '20000.00',
    interestOnBorrowedCapital: '100000.00',
    tenantName: 'Ravi Kumar',
    address: {
      addrDetail: '14 Park Street',
      cityOrTownOrDistrict: 'Pune',
      stateCode: '27',
      countryCode: '91',
      pinCode: '411001',
    },
    loan: {
      lender: 'B',
      lenderName: 'Example Bank',
      accountNo: 'LN12345',
      loanDate: '2020-06-15',
      totalLoanAmount: '3000000.00',
      outstandingAmount: '2500000.00',
    },
    ...details,
  },
});

describe('ITR-1 AY 2026-27 with a let-out house property', () => {
  it('maps the property, passes the official schema and the portal arithmetic', () => {
    const { draft, issues } = build(true, undefined, [letOut()]);
    expect(issues).toEqual([]);
    expect(checkPortalRules(draft.payload)).toEqual([]);
    const at = (pointer: string): unknown =>
      pointer
        .split('/')
        .filter(Boolean)
        .reduce<unknown>(
          (node, key) => (node as Record<string, unknown> | undefined)?.[key],
          draft.payload,
        );
    expect(at('/ITR/ITR1/ITR1_IncomeDeductions/TotalIncomeChargeableUnHP')).toBe(138000);
    expect(at('/ITR/ITR1/ITR1_IncomeDeductions/PropertyDetails/0/Rentdetails/IncomeOfHP')).toBe(
      138000,
    );
  });

  it('leaves a gap when the loan details behind the interest are missing (rule 220)', () => {
    const { draft } = build(true, undefined, [letOut({ loan: undefined })]);
    expect(
      draft.mapping.some(
        (entry) => entry.status === 'NO_SOURCE' && entry.path.endsWith('/Section24B'),
      ),
    ).toBe(true);
  });

  it('needs ITR-2 for a loss that must be carried forward', () => {
    const { draft } = build(true, undefined, [letOut({ interestOnBorrowedCapital: '700000.00' })]);
    expect(
      draft.mapping.some(
        (entry) =>
          entry.status === 'NO_SOURCE' &&
          entry.path === '/ITR/ITR1/ITR1_IncomeDeductions/TotalIncomeChargeableUnHP',
      ),
    ).toBe(true);
  });
});
