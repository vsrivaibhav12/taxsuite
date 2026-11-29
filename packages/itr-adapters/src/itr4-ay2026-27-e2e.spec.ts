import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CANDIDATE_ITR4_SCHEMA_V1_1, Draft04StructuralValidator } from '@taxsuite/validation';
import { computeTaxCase, createAy202627Bundle } from '@taxsuite/tax-engine';
import type { TaxCaseInput } from '@taxsuite/domain';
import {
  buildItr4Ay2026_27Draft,
  checkPortalRules,
  classifyDraftIssues,
  type Itr1IdentityInput,
} from './index';

/**
 * End to end on engineering data: engine (release ACT1961.AY2026-27.R1) to the ITR-4 adapter to
 * the official ITR-4 V1.1 schema. A pass proves structure only; amounts are owner-unverified.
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
      '../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_4',
      CANDIDATE_ITR4_SCHEMA_V1_1.schemaFileName,
    ),
  );
  return new Draft04StructuralValidator(
    { pin: CANDIDATE_ITR4_SCHEMA_V1_1, schemaBytes: bytes },
    { allowCandidate: true },
  );
}

const CASE_ID = '00000000-0000-4000-8000-0000000000c1';

function fact(id: string, factCode: string, value: string) {
  return {
    id,
    caseId: CASE_ID,
    factCode,
    value,
    status: 'CONFIRMED' as const,
    provenance: {},
    version: 1,
  };
}

const BUSINESS_44AD = {
  id: '00000000-0000-4000-8000-0000000000e5',
  headCode: 'BUSINESS_PROFESSION',
  sourceName: 'General store',
  grossAmount: '0.00',
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details: {
    scheme: 'S44AD',
    natureOfBusiness: '09028',
    receiptsDigital: '2000000.00',
    receiptsOther: '500000.00',
    financials: {
      partnerMemberOwnCapital: '600000.00',
      sundryCreditors: '150000.00',
      fixedAssets: '400000.00',
      inventories: '250000.00',
      sundryDebtors: '80000.00',
      cashInHand: '20000.00',
    },
  },
};

function caseInput(items: unknown[]): TaxCaseInput {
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
      fact('00000000-0000-4000-8000-0000000000a2', 'ITR_DUE_DATE', '2026-08-31'),
      fact('00000000-0000-4000-8000-0000000000a3', 'ITR_FILING_DATE', '2026-08-01'),
    ],
    incomeItems: items,
    capitalTransactions: [],
    deductions: [],
    credits: [],
    losses: [],
    elections: [],
    accountingSnapshotRefs: [],
  } as unknown as TaxCaseInput;
}

function build(items: unknown[]) {
  const request = {
    input: caseInput(items),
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
  const draft = buildItr4Ay2026_27Draft({
    input: request.input,
    computation,
    engineeringRelease: false,
    wholeRupeeRounding: true,
    identity,
    softwareIdentity: {
      swVersionNo: '1.0',
      swCreatedBy: 'SW00000000',
      jsonCreatedBy: 'SW00000000',
      intermediaryCity: 'Bengaluru',
      jsonCreationDate: '2026-11-27',
    },
  });
  return {
    computation,
    draft,
    issues: classifyDraftIssues(validator().validate(draft.payload).issues, draft.mapping),
  };
}

const at = (payload: unknown, pointer: string): unknown =>
  pointer
    .split('/')
    .filter(Boolean)
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], payload);

describe('ITR-4 AY 2026-27: presumptive income to the official schema', () => {
  it('maps a s.44AD business and passes the official V1.1 schema', () => {
    const { draft, issues } = build([BUSINESS_44AD]);
    expect(issues).toEqual([]);
    expect(draft.mapping.filter((entry) => !entry.status.startsWith('MAPPED'))).toEqual([]);
    // 20,00,000 x 6% + 5,00,000 x 8% = 1,20,000 + 40,000.
    const bp = '/ITR/ITR4/ScheduleBP/PersumptiveInc44AD';
    expect(at(draft.payload, `${bp}/GrsTotalTrnOver`)).toBe(2500000);
    expect(at(draft.payload, `${bp}/PersumptiveInc44AD6Per`)).toBe(120000);
    expect(at(draft.payload, `${bp}/PersumptiveInc44AD8Per`)).toBe(40000);
    expect(at(draft.payload, `${bp}/TotPersumptiveInc44AD`)).toBe(160000);
    expect(at(draft.payload, '/ITR/ITR4/IncomeDeductions/IncomeFromBusinessProf')).toBe(160000);
    expect(at(draft.payload, '/ITR/ITR4/IncomeDeductions/GrossTotIncome')).toBe(160000);
    expect(at(draft.payload, '/ITR/ITR4/FilingStatus/Form10IEAEarlierAYOldRegime')).toBe('NA');
  });

  it('totals the financial particulars and flags their absence (portal rule 139)', () => {
    const { draft } = build([BUSINESS_44AD]);
    const fin = '/ITR/ITR4/ScheduleBP/FinanclPartclrOfBusiness';
    // Liabilities: 6,00,000 capital + 1,50,000 creditors. Assets: 4,00,000 + 2,50,000 + 80,000 + 20,000.
    expect(at(draft.payload, `${fin}/TotCapLiabilities`)).toBe(750000);
    expect(at(draft.payload, `${fin}/TotalAssets`)).toBe(750000);
    const bare = {
      ...BUSINESS_44AD,
      details: { ...BUSINESS_44AD.details, financials: undefined },
    };
    const without = build([bare]);
    expect(
      without.draft.mapping.some(
        (entry) => entry.status === 'NO_SOURCE' && entry.path.endsWith('/FinanclPartclrOfBusiness'),
      ),
    ).toBe(true);
  });

  it('satisfies the portal arithmetic rules', () => {
    const { draft } = build([BUSINESS_44AD]);
    expect(checkPortalRules(draft.payload)).toEqual([]);
  });

  it('maps s.44ADA receipts at 50%', () => {
    const { draft, issues } = build([
      {
        ...BUSINESS_44AD,
        id: '00000000-0000-4000-8000-0000000000e6',
        details: {
          scheme: 'S44ADA',
          natureOfBusiness: '16003',
          receiptsDigital: '3000000.00',
          financials: BUSINESS_44AD.details.financials,
        },
      },
    ]);
    expect(issues).toEqual([]);
    expect(
      at(draft.payload, '/ITR/ITR4/ScheduleBP/PersumptiveInc44ADA/TotPersumptiveInc44ADA'),
    ).toBe(1500000);
    expect(checkPortalRules(draft.payload)).toEqual([]);
  });

  it('maps s.44AE goods carriages and flags a missing registration number as a gap', () => {
    const vehicle = (registrationNo?: string) => ({
      ...BUSINESS_44AD,
      id: '00000000-0000-4000-8000-0000000000e7',
      details: {
        scheme: 'S44AE',
        natureOfBusiness: '11008',
        vehicles: [
          { grossWeightKg: '16000', months: 12, ownership: 'OWN', registrationNo },
          { grossWeightKg: '9000', months: 6, ownership: 'HIRED', registrationNo: 'KA01AB1234' },
        ],
      },
    });
    const full = build([vehicle('KA01AA0001')]);
    expect(full.issues).toEqual([]);
    // 16 t x 1,000 x 12 = 1,92,000 plus 7,500 x 6 = 45,000.
    expect(at(full.draft.payload, '/ITR/ITR4/ScheduleBP/PersumptiveInc44AE/TotPersumInc44AE')).toBe(
      237000,
    );
    expect(at(full.draft.payload, '/ITR/ITR4/ScheduleBP/GoodsDtlsUs44AE/0/TonnageCapacity')).toBe(
      16,
    );
    const missing = build([vehicle(undefined)]);
    expect(
      missing.draft.mapping.some(
        (entry) => entry.status === 'NO_SOURCE' && entry.path.includes('GoodsDtlsUs44AE'),
      ),
    ).toBe(true);
  });

  it('adds salary and business income into one gross total income that ties to the heads', () => {
    const salary = {
      id: '00000000-0000-4000-8000-0000000000e1',
      headCode: 'SALARY',
      sourceName: 'Employer A',
      grossAmount: '600007.00',
      exemptAmount: '0.00',
      currencyCode: 'INR',
      details: { employerName: 'Employer A', professionalTax: '0.00' },
    };
    const { draft, issues } = build([salary, BUSINESS_44AD]);
    expect(issues).toEqual([]);
    expect(checkPortalRules(draft.payload)).toEqual([]);
    // Salary 6,00,007 - 75,000 = 5,25,007; business 1,60,000.
    expect(at(draft.payload, '/ITR/ITR4/IncomeDeductions/GrossTotIncome')).toBe(685007);
  });
});
