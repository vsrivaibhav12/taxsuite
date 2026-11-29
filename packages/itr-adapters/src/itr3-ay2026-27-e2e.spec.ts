import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TaxCaseInput } from '@taxsuite/domain';
import { computeTaxCase, createAy202627Bundle } from '@taxsuite/tax-engine';
import { CANDIDATE_ITR3_SCHEMA_V1_1, Draft04StructuralValidator } from '@taxsuite/validation';
import { describe, expect, it } from 'vitest';
import { classifyDraftIssues } from './draft-validation';
import { buildItr3Ay2026_27Draft, checkPortalRules, type Itr1IdentityInput } from './index';

/**
 * Engine (release ACT1961.AY2026-27.R1) to the ITR-3 adapter to the official ITR-3 V1.1 schema, for
 * a trader on regular books whose only income is business income. A pass proves structure and the
 * statements' arithmetic only; amounts and the questionnaire facts are owner-unverified.
 */
const CASE_ID = '00000000-0000-4000-8000-0000000000c3';
const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

const identity: Itr1IdentityInput = {
  pan: 'ABCPE1234F',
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

const ledger = (
  ledgerName: string,
  line: string,
  closingAmount: string,
  closingSide: 'DR' | 'CR',
) => ({
  ledgerName,
  tallyGroup: 'Group',
  primaryGroup: 'Group',
  closingAmount,
  closingSide,
  line,
});

// Profit before tax 2,00,000: 20,00,000 - 12,00,000 - 4,00,000 - 1,00,000 - 1,00,000.
const LEDGERS = [
  ledger('Owner Capital', 'BS_CAPITAL', '1000000.00', 'CR'),
  ledger('Sundry Creditors', 'BS_CREDITORS', '200000.00', 'CR'),
  ledger('Furniture', 'BS_FIXED_ASSET_NET', '400000.00', 'DR'),
  ledger('Cash and bank', 'BS_BANK', '300000.00', 'DR'),
  ledger('Sundry Debtors', 'BS_DEBTORS', '700000.00', 'DR'),
  ledger('Sales', 'PL_SALES_GOODS', '2000000.00', 'CR'),
  ledger('Purchases', 'PL_PURCHASES', '1200000.00', 'DR'),
  ledger('Salaries', 'PL_EXP_SALARY_WAGES', '400000.00', 'DR'),
  ledger('Rent', 'PL_EXP_RENT', '100000.00', 'DR'),
  ledger('Depreciation', 'PL_EXP_DEPRECIATION', '100000.00', 'DR'),
];

function fact(n: number, factCode: string, value: string) {
  return {
    id: ID(n),
    caseId: CASE_ID,
    factCode,
    value,
    status: 'CONFIRMED' as const,
    provenance: {},
    version: 1,
  };
}

const FACTS = [
  ['ITR_DUE_DATE', '2026-10-31'],
  ['ITR_FILING_DATE', '2026-10-20'],
  ['RESIDENTIAL_STATUS', 'RES'],
  ['SEVENTH_PROVISO_139', 'N'],
  ['HELD_UNLISTED_EQ_SHARES', 'N'],
  ['FII_FPI', 'N'],
  ['FOREIGN_EXCHANGE_TRANSACTIONS', 'N'],
  ['FOREIGN_ASSETS', 'NO'],
  ['AUDIT_LIABLE_44AA', 'Y'],
  ['AUDIT_PRESUMPTIVE_DECLARED', 'N'],
  ['AUDIT_LIABLE_44AB', 'N'],
  ['AUDIT_LIABLE_92E', 'N'],
  ['AUDIT_ACCOUNTS_AUDITED_UNDER_OTHER_LAW', 'N'],
  ['ACCOUNTING_METHOD', 'MERC'],
  ['ACCOUNTING_METHOD_CHANGED', 'N'],
  ['STOCK_VALUATION_RAW_MATERIAL', '3'],
  ['STOCK_VALUATION_FINISHED_GOODS', '3'],
  ['STOCK_VALUATION_METHOD_CHANGED', 'N'],
  ['SCHEDULE_TPSA_APPLIES', 'N'],
  ['BOOKS_STOCK_OPENING_FINISHED', '0.00'],
  ['BOOKS_STOCK_CLOSING_FINISHED', '0.00'],
].map(([code, value], index) => fact(100 + index, code!, value!));

const business = {
  id: ID(2),
  headCode: 'BUSINESS_PROFESSION',
  sourceName: 'Sharma Traders',
  grossAmount: '0.00',
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details: {
    scheme: 'BOOKS',
    natureOfBusiness: '09028',
    netProfitPerBooks: '200000.00',
    bookDepreciation: '100000.00',
    additions: [{ section: 'S40A_3', amount: '15000.00' }],
    depreciationBlocks: [{ code: 'FURNITURE_FITTINGS', openingWdv: '1000000.00' }],
  },
};

function caseInput(extra: Partial<TaxCaseInput> = {}): TaxCaseInput {
  return {
    case: {
      id: CASE_ID,
      firmId: ID(900),
      clientId: ID(901),
      taxPeriod: {
        id: ID(902),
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
    facts: FACTS,
    incomeItems: [business],
    capitalTransactions: [],
    deductions: [],
    credits: [],
    losses: [],
    elections: [{ id: ID(903), electionCode: 'REGIME_PREFERENCE', selectedValue: 'NEW_REGIME' }],
    accountingSnapshotRefs: [],
    books: {
      importId: ID(904),
      snapshotSha256: 'd'.repeat(64),
      companyName: 'Sharma Traders',
      periodStart: '2025-04-01',
      periodEnd: '2026-03-31',
      ledgers: LEDGERS,
    },
    ...extra,
  } as unknown as TaxCaseInput;
}

function validator(): Draft04StructuralValidator {
  const bytes = readFileSync(
    path.resolve(
      __dirname,
      '../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_3',
      CANDIDATE_ITR3_SCHEMA_V1_1.schemaFileName,
    ),
  );
  return new Draft04StructuralValidator(
    { pin: CANDIDATE_ITR3_SCHEMA_V1_1, schemaBytes: bytes },
    { allowCandidate: true },
  );
}

function build(extra: Partial<TaxCaseInput> = {}) {
  const input = caseInput(extra);
  const computation = computeTaxCase({
    input,
    rules: createAy202627Bundle(),
    engineVersion: '0.1.0',
    computedAt: '2026-06-01T10:00:00Z',
    mode: 'FINAL',
    snapshot: { id: ID(905), sha256: 'a'.repeat(64), confirmed: true },
  });
  const draft = buildItr3Ay2026_27Draft({
    input,
    computation,
    engineeringRelease: false,
    wholeRupeeRounding: true,
    identity,
    softwareIdentity: {
      swVersionNo: '1.0',
      swCreatedBy: 'SW00000000',
      jsonCreatedBy: 'SW00000000',
      intermediaryCity: 'Bengaluru',
      jsonCreationDate: '2026-11-29',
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

describe('ITR-3 AY 2026-27: a trader on regular books to the official schema', () => {
  it('has no schema defect and only the gaps it reports itself', () => {
    const { draft, issues } = build();
    expect(issues.filter((issue) => issue.category === 'SCHEMA_DEFECT')).toEqual([]);
    const gapPaths = new Set(
      draft.mapping
        .filter((entry) => !entry.status.startsWith('MAPPED'))
        .map((entry) => entry.path),
    );
    const unexplained = issues.filter(
      (issue) =>
        !gapPaths.has(issue.pointer) &&
        ![...gapPaths].some((gap) => issue.pointer.startsWith(`${gap}/`)),
    );
    expect(unexplained.map((issue) => `${issue.pointer}: ${issue.message}`)).toEqual([]);
  });

  it('carries the business income through to the tax computation', () => {
    const { computation, draft } = build();
    // 2,00,000 + 1,00,000 + 15,000 - 1,00,000 (10% of 10,00,000) = 2,15,000.
    expect(computation.incomeByHead['BUSINESS_PROFESSION']).toBe('215000.00');
    const p = draft.payload;
    expect(at(p, '/ITR/ITR3/ITR3ScheduleBP/IncChrgUnHdProftGain')).toBe(215000);
    expect(at(p, '/ITR/ITR3/PartB-TI/ProfBusGain/TotProfBusGain')).toBe(215000);
    expect(at(p, '/ITR/ITR3/PartB-TI/GrossTotalIncome')).toBe(215000);
    expect(at(p, '/ITR/ITR3/PartB-TI/TotalIncome')).toBe(215000);
    expect(at(p, '/ITR/ITR3/PartB_TTI/ComputationOfTaxLiability/NetTaxLiability')).toBe(0);
  });

  it('writes the form header, identity and the balanced statements', () => {
    const { draft } = build();
    const p = draft.payload;
    expect(at(p, '/ITR/ITR3/Form_ITR3/FormName')).toBe('ITR-3');
    expect(at(p, '/ITR/ITR3/PartA_GEN1/PersonalInfo/PAN')).toBe('ABCPE1234F');
    expect(at(p, '/ITR/ITR3/PartA_GEN1/FilingStatus/ReturnFileSec')).toBe(11);
    expect(at(p, '/ITR/ITR3/PARTA_PL/DebitsToPL/PBT')).toBe(200000);
    expect(at(p, '/ITR/ITR3/PARTA_BS/FundSrc/TotFundSrc')).toBe(
      at(p, '/ITR/ITR3/PARTA_BS/FundApply/TotFundApply'),
    );
    expect(draft.formCode).toBe('ITR-3');
  });

  it('reports each missing questionnaire answer as a gap, never a default', () => {
    const { draft } = build({
      facts: FACTS.filter(
        (item) => !['RESIDENTIAL_STATUS', 'AUDIT_LIABLE_44AB'].includes(item.factCode),
      ),
    });
    const missing = draft.mapping
      .filter((entry) => entry.status === 'NO_SOURCE')
      .map((entry) => entry.path);
    expect(missing).toEqual(
      expect.arrayContaining([
        '/ITR/ITR3/PartA_GEN1/FilingStatus/ResidentialStatus',
        '/ITR/ITR3/PartA_GEN2/AuditInfo/LiableSec44ABflg',
      ]),
    );
  });

  it('says so when the case has no confirmed trial balance', () => {
    const input = caseInput();
    delete input.books;
    const computation = computeTaxCase({
      input,
      rules: createAy202627Bundle(),
      engineVersion: '0.1.0',
      computedAt: '2026-06-01T10:00:00Z',
      mode: 'FINAL',
      snapshot: { id: ID(905), sha256: 'a'.repeat(64), confirmed: true },
    });
    const draft = buildItr3Ay2026_27Draft({
      input,
      computation,
      engineeringRelease: false,
      wholeRupeeRounding: true,
      identity,
    });
    expect(
      draft.mapping.some(
        (entry) => entry.path === '/ITR/ITR3/PARTA_BS' && entry.status === 'NO_SOURCE',
      ),
    ).toBe(true);
  });
  it('passes the department arithmetic rules and catches a tampered figure', () => {
    const { draft } = build();
    expect(checkPortalRules(draft.payload)).toEqual([]);
    const tampered = structuredClone(draft.payload);
    const bump = (pointer: string, by: number): void => {
      const keys = pointer.split('/').filter(Boolean);
      const last = keys.pop() as string;
      const parent = keys.reduce<Record<string, unknown>>(
        (node, key) => node[key] as Record<string, unknown>,
        tampered,
      );
      parent[last] = (parent[last] as number) + by;
    };
    bump('/ITR/ITR3/ITR3ScheduleBP/BusinessIncOthThanSpec/AmtDebPLDisallowUs40A', 1);
    bump('/ITR/ITR3/PARTA_BS/FundSrc/TotFundSrc', 5);
    const rules = checkPortalRules(tampered).map((violation) => violation.rule);
    expect(rules).toEqual(expect.arrayContaining([52, 254]));
  });
});
