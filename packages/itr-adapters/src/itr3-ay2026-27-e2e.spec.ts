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

// ---- Loss schedules (A-108, A-109).
const losingLedgers = () =>
  LEDGERS.map((item) => {
    if (item.ledgerName === 'Sales') return { ...item, closingAmount: '500000.00' };
    if (item.ledgerName === 'Owner Capital') return { ...item, closingAmount: '2500000.00' };
    return item;
  });

const losingBusiness = {
  ...business,
  details: { ...business.details, netProfitPerBooks: '-1300000.00' },
};

const bfLoss = (n: number, head: string, origin: string, amount: string, filed?: string) => ({
  id: ID(n),
  lossHeadCode: head,
  lossTypeCode: 'BROUGHT_FORWARD',
  originPeriodCode: origin,
  openingAmount: amount,
  utilisedAmount: '0.00',
  closingAmount: amount,
  verified: true,
  ...(filed ? { priorReturnFilingDate: filed } : {}),
});

function lossIssues(extra: Partial<TaxCaseInput>) {
  const built = build(extra);
  const gapPaths = new Set(
    built.draft.mapping.filter((entry) => !entry.status.startsWith('MAPPED')).map((e) => e.path),
  );
  const unexplained = built.issues.filter(
    (issue) =>
      issue.category === 'SCHEMA_DEFECT' ||
      (!gapPaths.has(issue.pointer) &&
        ![...gapPaths].some((gap) => issue.pointer.startsWith(`${gap}/`))),
  );
  return { ...built, unexplained: unexplained.map((i) => `${i.pointer}: ${i.message}`) };
}

describe('ITR-3 AY 2026-27: business loss schedules', () => {
  const ROOT = '/ITR/ITR3';
  const losing = () => ({
    incomeItems: [losingBusiness],
    books: { ...caseInput().books!, ledgers: losingLedgers() },
  });
  const cflPath = (name: string) => `${ROOT}/ScheduleCFL/${name}/LossSummaryDetail`;
  const cfl = (name: string) =>
    `${ROOT}/ScheduleCFL/${name}/LossSummaryDetail/BusLossOthThanSpecLossCF`;

  it('carries the year loss and the unabsorbed depreciation forward', () => {
    const { draft, computation, unexplained } = lossIssues(
      losing() as unknown as Partial<TaxCaseInput>,
    );
    expect(unexplained).toEqual([]);
    const p = draft.payload;
    // Loss before depreciation 1,185,000 (-1,300,000 + 100,000 book depreciation + 15,000 s.40A(3)).
    expect(computation.selectedRegimeDetail?.businessBooks?.settlement.currentYearLoss).toBe(
      '1185000.00',
    );
    expect(at(p, `${ROOT}/ITR3ScheduleBP/IncChrgUnHdProftGain`)).toBe(-1285000);
    expect(at(p, `${ROOT}/ScheduleCYLA/TotalCurYr/TotBusLoss`)).toBe(1185000);
    expect(at(p, `${ROOT}/ScheduleCYLA/LossRemAftSetOff/BalBusLossAftSetoff`)).toBe(1185000);
    expect(at(p, cfl('CurrentAYloss'))).toBe(1185000);
    expect(at(p, cfl('TotalLossCFSummary'))).toBe(1185000);
    expect(at(p, `${ROOT}/ITR3ScheduleUD/CurBalCFNY`)).toBe(100000);
    expect(at(p, `${ROOT}/ITR3ScheduleUD/TotDepritBalCFNY`)).toBe(0);
    expect(at(p, `${ROOT}/PartB-TI/LossesOfCurrentYearCarriedFwd`)).toBe(1185000);
    expect(at(p, `${ROOT}/PartB-TI/GrossTotalIncome`)).toBe(0);
    expect(checkPortalRules(p)).toEqual([]);
  });

  it('sets brought-forward business losses off oldest first and carries the rest', () => {
    const { draft, unexplained } = lossIssues({
      losses: [
        bfLoss(30, 'BUSINESS_LOSS', 'FY2023-24', '300000.00', '2024-07-30'),
        bfLoss(31, 'BUSINESS_LOSS', 'FY2021-22', '50000.00', '2022-07-31'),
      ] as never,
    });
    expect(unexplained).toEqual([]);
    const p = draft.payload;
    // Income 2,15,000: 50,000 of FY2021-22 and 1,65,000 of FY2023-24 are set off; 1,35,000 is left.
    const bfla = `${ROOT}/ScheduleBFLA`;
    expect(at(p, `${bfla}/BusProfExclSpecProf/IncBFLA/BFlossPrevYrUndSameHeadSetoff`)).toBe(215000);
    expect(at(p, `${bfla}/TotalBFLossSetOff/TotBFLossSetoff`)).toBe(215000);
    const row = (name: string) => `${ROOT}/ScheduleCFL/${name}/CarryFwdLossDetail`;
    expect(at(p, `${row('LossCFCurrentAssmntYear2025')}/BusLossOthThanSpecLossCF`)).toBe(300000);
    expect(at(p, `${row('LossCFCurrentAssmntYear2023')}/DateOfFiling`)).toBe('2022-07-31');
    expect(at(p, cfl('TotalOfBFLossesEarlierYrs'))).toBe(350000);
    expect(at(p, cfl('TotalLossCFSummary'))).toBe(135000);
    expect(at(p, `${ROOT}/PartB-TI/BroughtFwdLossesSetoff`)).toBe(215000);
    expect(at(p, `${ROOT}/PartB-TI/GrossTotalIncome`)).toBe(0);
    expect(checkPortalRules(p)).toEqual([]);
  });

  it('asks for the filing date of an earlier return that is not recorded', () => {
    const { draft } = lossIssues({
      losses: [bfLoss(30, 'BUSINESS_LOSS', 'FY2023-24', '100000.00')] as never,
    });
    expect(
      draft.mapping.some(
        (entry) =>
          entry.path.endsWith('LossCFCurrentAssmntYear2025/CarryFwdLossDetail/DateOfFiling') &&
          entry.status === 'NO_SOURCE',
      ),
    ).toBe(true);
  });

  it('writes unabsorbed depreciation of two origin years in Schedule UD', () => {
    const { draft, unexplained } = lossIssues({
      losses: [
        bfLoss(40, 'UNABSORBED_DEPRECIATION', 'FY2019-20', '40000.00'),
        bfLoss(41, 'UNABSORBED_DEPRECIATION', 'FY2022-23', '80000.00'),
      ] as never,
    });
    expect(unexplained).toEqual([]);
    const p = draft.payload;
    expect(at(p, `${ROOT}/ITR3ScheduleUD/ScheduleUD`)).toEqual([
      expect.objectContaining({ AssYr: '2020-21', AmtBFUD: 40000, AmtDeprSOCY: 40000, BalCFNY: 0 }),
      expect.objectContaining({ AssYr: '2023-24', AmtBFUD: 80000, AmtDeprSOCY: 80000, BalCFNY: 0 }),
    ]);
    expect(at(p, `${ROOT}/ITR3ScheduleUD/TotBFUDepritAmt`)).toBe(120000);
    expect(at(p, `${ROOT}/ScheduleBFLA/TotalBFLossSetOff/TotUnabsorbedDeprSetoff`)).toBe(120000);
    expect(at(p, `${ROOT}/PartB-TI/GrossTotalIncome`)).toBe(95000);
    expect(checkPortalRules(p)).toEqual([]);
  });

  it('does not carry the year loss forward when the return is late, but keeps depreciation', () => {
    const { draft, unexplained } = lossIssues({
      ...(losing() as unknown as Partial<TaxCaseInput>),
      facts: FACTS.map((item) =>
        item.factCode === 'ITR_FILING_DATE' ? { ...item, value: '2026-11-15' } : item,
      ),
    });
    expect(unexplained).toEqual([]);
    const p = draft.payload;
    expect(at(p, cfl('CurrentAYloss'))).toBe(0);
    expect(at(p, `${ROOT}/PartB-TI/LossesOfCurrentYearCarriedFwd`)).toBe(0);
    expect(at(p, `${ROOT}/ITR3ScheduleUD/CurBalCFNY`)).toBe(100000);
    expect(at(p, `${ROOT}/PartA_GEN1/FilingStatus/ReturnFileSec`)).toBe(12);
  });

  it('catches a tampered loss figure', () => {
    const { draft } = lossIssues({
      losses: [bfLoss(30, 'BUSINESS_LOSS', 'FY2023-24', '300000.00', '2024-07-30')] as never,
    });
    const tampered = structuredClone(draft.payload);
    const bfla = at(tampered, `${ROOT}/ScheduleBFLA/TotalBFLossSetOff`) as Record<string, number>;
    bfla['TotBFLossSetoff'] = (bfla['TotBFLossSetoff'] ?? 0) + 1;
    const cfl = at(tampered, cflPath('TotalLossCFSummary')) as Record<string, number>;
    cfl['BusLossOthThanSpecLossCF'] = (cfl['BusLossOthThanSpecLossCF'] ?? 0) + 7;
    expect(checkPortalRules(tampered).length).toBeGreaterThan(0);
  });
});

// ---- Salary, house property and other sources beside the business.
const employment = {
  id: ID(60),
  headCode: 'SALARY',
  sourceName: 'Employer A',
  grossAmount: '600000.00',
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details: {
    employerName: 'Employer A',
    employerTan: 'BLRA12345B',
    employerAddress: {
      addrDetail: '1 MG Road',
      cityOrTownOrDistrict: 'Bengaluru',
      stateCode: '15',
      pinCode: '560001',
    },
  },
};

const interest = (n: number, subheadCode: string, amount: string) => ({
  id: ID(n),
  headCode: 'OTHER_SOURCES',
  subheadCode,
  sourceName: subheadCode,
  grossAmount: amount,
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details: {},
});

const letOut = {
  id: ID(65),
  headCode: 'HOUSE_PROPERTY',
  subheadCode: 'LET_OUT',
  sourceName: 'Flat in Pune',
  grossAmount: '120000.00',
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details: {
    propertyType: 'LET_OUT',
    tenantName: 'Ravi Kumar',
    address: {
      addrDetail: '14 Park Street',
      cityOrTownOrDistrict: 'Pune',
      stateCode: '27',
      countryCode: '91',
      pinCode: '411001',
    },
  },
};

describe('ITR-3 AY 2026-27: salary, house property and other sources beside the business', () => {
  const ROOT = '/ITR/ITR3';
  const withHeads = () =>
    ({
      incomeItems: [
        business,
        employment,
        interest(61, 'SAVINGS_ACCOUNT_INTEREST', '40000.00'),
        interest(62, 'FIXED_DEPOSIT_INTEREST', '60000.00'),
        letOut,
      ],
    }) as unknown as Partial<TaxCaseInput>;

  it('writes the three schedules and carries each head through the set-off schedules', () => {
    const { draft, computation, unexplained } = lossIssues(withHeads());
    expect(unexplained).toEqual([]);
    const p = draft.payload;
    // 6,00,000 less the 75,000 standard deduction under the new regime.
    expect(computation.incomeByHead['SALARY']).toBe('525000.00');
    expect(computation.incomeByHead['OTHER_SOURCES']).toBe('100000.00');
    expect(at(p, `${ROOT}/ScheduleS/TotIncUnderHeadSalaries`)).toBe(525000);
    expect(at(p, `${ROOT}/ScheduleOS/IncChargeable`)).toBe(100000);
    expect(at(p, `${ROOT}/ScheduleCYLA/Salary/IncCYLA/IncOfCurYrAfterSetOff`)).toBe(525000);
    expect(
      at(p, `${ROOT}/ScheduleBFLA/OthSrcExclRaceHorse/IncBFLA/IncOfCurYrAfterSetOffBFLosses`),
    ).toBe(100000);
    const total = Number(computation.totalIncome.split('.')[0]);
    expect(at(p, `${ROOT}/PartB-TI/TotalIncome`)).toBe(total);
    expect(checkPortalRules(p)).toEqual([]);
  });
});

describe('ITR-3 AY 2026-27: set-off between heads', () => {
  const ROOT = '/ITR/ITR3';
  const old = [{ id: ID(903), electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' }];
  const loss = (draft: { payload: unknown }, pointer: string) =>
    at(draft.payload, `${ROOT}/${pointer}`);

  it('sets a house property loss off against salary and carries the rest forward', () => {
    const lossy = {
      ...letOut,
      details: { ...letOut.details, interestOnBorrowedCapital: '400000.00' },
    };
    const { draft, unexplained } = lossIssues({
      elections: old,
      incomeItems: [business, employment, lossy],
    } as unknown as Partial<TaxCaseInput>);
    expect(unexplained).toEqual([]);
    // 1,20,000 - 36,000 - 4,00,000 = -3,16,000: Rs 2,00,000 against salary, 1,16,000 carried.
    expect(loss(draft, 'ScheduleCYLA/TotalCurYr/TotHPlossCurYr')).toBe(316000);
    expect(loss(draft, 'ScheduleCYLA/Salary/IncCYLA/HPlossCurYrSetoff')).toBe(200000);
    expect(loss(draft, 'ScheduleCYLA/LossRemAftSetOff/BalHPlossCurYrAftSetoff')).toBe(116000);
    expect(loss(draft, 'ScheduleCFL/CurrentAYloss/LossSummaryDetail/TotalHPPTILossCF')).toBe(
      116000,
    );
    expect(loss(draft, 'PartB-TI/CurrentYearLoss')).toBe(200000);
    expect(loss(draft, 'PartB-TI/LossesOfCurrentYearCarriedFwd')).toBe(116000);
    expect(checkPortalRules(draft.payload)).toEqual([]);
  });

  it('sets a business loss off against house property and other sources', () => {
    const { draft, unexplained, computation } = lossIssues({
      incomeItems: [losingBusiness, interest(61, 'SAVINGS_ACCOUNT_INTEREST', '60000.00'), letOut],
      books: { ...caseInput().books!, ledgers: losingLedgers() },
    } as unknown as Partial<TaxCaseInput>);
    expect(unexplained).toEqual([]);
    expect(computation.selectedRegimeDetail?.businessBooks?.settlement.lossAgainstOtherHeads).toBe(
      '144000.00',
    );
    // House property income 1,20,000 - 36,000 = 84,000, then 60,000 of other sources.
    expect(loss(draft, 'ScheduleCYLA/HP/IncCYLA/BusLossSetoff')).toBe(84000);
    expect(loss(draft, 'ScheduleCYLA/OthSrcExclRaceHorse/IncCYLA/BusLossSetoff')).toBe(60000);
    expect(loss(draft, 'ScheduleCYLA/TotalLossSetOff/TotBusLossSetoff')).toBe(144000);
    expect(
      loss(draft, 'ScheduleCFL/CurrentAYloss/LossSummaryDetail/BusLossOthThanSpecLossCF'),
    ).toBe(1041000);
    expect(loss(draft, 'PartB-TI/CurrentYearLoss')).toBe(144000);
    expect(loss(draft, 'PartB-TI/GrossTotalIncome')).toBe(0);
    expect(checkPortalRules(draft.payload)).toEqual([]);
  });

  it('sets a brought-forward house property loss off against house property income', () => {
    const { draft, unexplained } = lossIssues({
      losses: [bfLoss(70, 'HOUSE_PROPERTY', 'FY2023-24', '50000.00', '2024-07-30')],
      incomeItems: [business, letOut],
    } as unknown as Partial<TaxCaseInput>);
    expect(unexplained).toEqual([]);
    expect(loss(draft, 'ScheduleBFLA/HP/IncBFLA/BFlossPrevYrUndSameHeadSetoff')).toBe(50000);
    expect(
      loss(draft, 'ScheduleCFL/LossCFCurrentAssmntYear2025/CarryFwdLossDetail/TotalHPPTILossCF'),
    ).toBe(50000);
    expect(loss(draft, 'PartB-TI/BroughtFwdLossesSetoff')).toBe(50000);
    expect(checkPortalRules(draft.payload)).toEqual([]);
  });
});

describe('ITR-3 AY 2026-27: schedules behind the taxes paid', () => {
  const ROOT = '/ITR/ITR3';
  const credit = (
    n: number,
    creditType: string,
    amountClaimed: string,
    extra: Record<string, unknown> = {},
  ) => ({
    id: ID(n),
    creditType,
    amountClaimed,
    details: {},
    ...extra,
  });
  const credits = () => [
    credit(80, 'TDS', '30000.00', { deductorOrBank: 'Employer A' }),
    credit(81, 'TDS', '12000.00', {
      deductorOrBank: 'Buyer Co',
      details: {
        deductorTan: 'BLRB12345C',
        section: '194C',
        grossAmount: '600000.00',
        headOfIncome: 'BP',
      },
    }),
    credit(82, 'TCS', '5000.00', {
      deductorOrBank: 'Seller Co',
      details: { collectorTan: 'BLRC12345D' },
    }),
    credit(83, 'ADVANCE_TAX', '20000.00', {
      reference: '0510308/00123',
      paymentDate: '2026-03-10',
    }),
  ];

  it('writes TDS on salary and on business receipts, TCS and the challan', () => {
    const { draft, unexplained, computation } = lossIssues({
      incomeItems: [business, employment],
      credits: credits(),
    } as unknown as Partial<TaxCaseInput>);
    expect(unexplained).toEqual([]);
    const p = draft.payload;
    expect(computation.taxCreditsAllowed).toBe('67000.00');
    expect(at(p, `${ROOT}/ScheduleTDS1/TotalTDSonSalaries`)).toBe(30000);
    expect(at(p, `${ROOT}/ScheduleTDS2/TotalTDSonOthThanSals`)).toBe(12000);
    expect(at(p, `${ROOT}/ScheduleTDS2/TDSOthThanSalaryDtls/0/TDSSection`)).toBe('94C');
    expect(at(p, `${ROOT}/ScheduleTCS/TotalSchTCS`)).toBe(5000);
    expect(at(p, `${ROOT}/ScheduleIT/TotalTaxPayments`)).toBe(20000);
    expect(at(p, `${ROOT}/PartB_TTI/TaxPaid/TaxesPaid/TotalTaxesPaid`)).toBe(67000);
    expect(checkPortalRules(p)).toEqual([]);
  });

  it('asks for what a non-salary TDS credit is missing', () => {
    const { draft } = lossIssues({
      incomeItems: [business],
      credits: [credit(81, 'TDS', '12000.00', { deductorOrBank: 'Buyer Co' })],
    } as unknown as Partial<TaxCaseInput>);
    expect(
      draft.mapping.some(
        (entry) => entry.path === `${ROOT}/ScheduleTDS2` && entry.status === 'NO_SOURCE',
      ),
    ).toBe(true);
  });

  it('catches a tampered TDS total', () => {
    const { draft } = lossIssues({
      incomeItems: [business, employment],
      credits: credits(),
    } as unknown as Partial<TaxCaseInput>);
    const tampered = structuredClone(draft.payload);
    const schedule = at(tampered, `${ROOT}/ScheduleTDS2`) as Record<string, number>;
    schedule['TotalTDSonOthThanSals'] = (schedule['TotalTDSonOthThanSals'] ?? 0) + 100;
    const rules = checkPortalRules(tampered).map((violation) => violation.rule);
    expect(rules).toEqual(expect.arrayContaining([1004]));
  });
});

describe('ITR-3 AY 2026-27: Chapter VI-A', () => {
  const ROOT = '/ITR/ITR3';
  const elections = [
    { id: ID(903), electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' },
  ];
  const claim = (n: number, provisionCode: string, amount: string) => ({
    id: ID(n),
    provisionCode,
    claimedAmount: amount,
    approvedAmount: amount,
    evidenceStatus: 'SUPPORTED',
    details: {},
  });

  it('writes the allowed deductions by section with the part totals Part B-TI repeats', () => {
    const { draft, computation } = lossIssues({
      elections,
      deductions: [claim(90, '80C', '150000.00'), claim(91, '80D', '25000.00')],
    } as unknown as Partial<TaxCaseInput>);
    expect(computation.deductionsAllowed).toBe('175000.00');
    const p = draft.payload;
    expect(at(p, `${ROOT}/ScheduleVIA/DeductUndChapVIA/Section80C`)).toBe(150000);
    expect(at(p, `${ROOT}/ScheduleVIA/DeductUndChapVIA/TotPartBchapterVIA`)).toBe(175000);
    expect(at(p, `${ROOT}/PartB-TI/DeductionsUndSchVIADtl/PartBchapterVIA`)).toBe(175000);
    expect(at(p, `${ROOT}/PartB-TI/DeductionsUndSchVIADtl/TotDeductUndSchVIA`)).toBe(175000);
    expect(at(p, `${ROOT}/PartB-TI/TotalIncome`)).toBe(
      Number(computation.totalIncome.split('.')[0]),
    );
    expect(checkPortalRules(p)).toEqual([]);
    expect(
      draft.mapping.some(
        (entry) => entry.path === `${ROOT}/Schedule80C` && entry.status === 'NO_SOURCE',
      ),
    ).toBe(true);
  });

  it('catches a Part B total that is not the sum of its sections', () => {
    const { draft } = lossIssues({
      elections,
      deductions: [claim(90, '80C', '150000.00')],
    } as unknown as Partial<TaxCaseInput>);
    const tampered = structuredClone(draft.payload);
    const via = at(tampered, `${ROOT}/ScheduleVIA/DeductUndChapVIA`) as Record<string, number>;
    via['TotPartBchapterVIA'] = (via['TotPartBchapterVIA'] ?? 0) + 1000;
    expect(checkPortalRules(tampered).map((violation) => violation.rule)).toEqual(
      expect.arrayContaining([790]),
    );
  });
});

describe('ITR-3 AY 2026-27: capital gains beside the business', () => {
  const ROOT = '/ITR/ITR3';
  const shares = (n: number, overrides: Record<string, unknown> = {}) => ({
    id: ID(n),
    assetClass: 'UNLISTED_SHARES',
    transactionType: 'TRANSFER',
    transferExpenses: '0.00',
    improvementCost: '0.00',
    sttAmount: '0.00',
    details: {},
    acquisitionDate: '2025-06-01',
    transferDate: '2025-12-01',
    grossConsideration: '800000.00',
    acquisitionCost: '500000.00',
    ...overrides,
  });
  const old = [{ id: ID(903), electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' }];

  it('writes a short-term gain at slab rates through Schedules CG, CYLA, BFLA and Part B-TI', () => {
    const { draft, computation, unexplained } = lossIssues({
      capitalTransactions: [shares(120)],
    } as unknown as Partial<TaxCaseInput>);
    expect(unexplained).toEqual([]);
    const p = draft.payload;
    expect(computation.incomeByHead['CAPITAL_GAINS']).toBe('300000.00');
    expect(at(p, `${ROOT}/PartB-TI/CapGain/ShortTerm/ShortTermAppRate`)).toBe(300000);
    expect(at(p, `${ROOT}/PartB-TI/CapGain/TotalCapGains`)).toBe(300000);
    expect(at(p, `${ROOT}/ScheduleCYLA/STCGAppRate/IncCYLA/IncOfCurYrAfterSetOff`)).toBe(300000);
    expect(at(p, `${ROOT}/ScheduleBFLA/STCGAppRate/IncBFLA/IncOfCurYrAfterSetOffBFLosses`)).toBe(
      300000,
    );
    expect(at(p, `${ROOT}/PartB-TI/GrossTotalIncome`)).toBe(
      Number(computation.totalIncome.split('.')[0]) +
        Number(computation.deductionsAllowed.split('.')[0]),
    );
    expect(checkPortalRules(p)).toEqual([]);
  });

  it('sets a house property loss off against slab-rate gains once salary and other sources are used', () => {
    const lossy = {
      ...letOut,
      details: { ...letOut.details, interestOnBorrowedCapital: '400000.00' },
    };
    const { draft, unexplained } = lossIssues({
      elections: old,
      incomeItems: [business, lossy],
      capitalTransactions: [shares(121)],
    } as unknown as Partial<TaxCaseInput>);
    expect(unexplained).toEqual([]);
    const p = draft.payload;
    // The Rs 2,00,000 cap is taken from the gain: 3,00,000 - 2,00,000.
    expect(at(p, `${ROOT}/ScheduleCYLA/STCGAppRate/IncCYLA/HPlossCurYrSetoff`)).toBe(200000);
    expect(at(p, `${ROOT}/ScheduleCYLA/STCGAppRate/IncCYLA/IncOfCurYrAfterSetOff`)).toBe(100000);
    expect(at(p, `${ROOT}/PartB-TI/CurrentYearLoss`)).toBe(200000);
    expect(checkPortalRules(p)).toEqual([]);
  });
});

describe('ITR-3 AY 2026-27: a manufacturer', () => {
  const ROOT = '/ITR/ITR3';
  // The hand-worked books of the engine's statements test: cost of goods produced 5,40,000,
  // gross profit 5,00,000 and profit before tax 3,80,000.
  const manufacturingLedgers = [
    ledger('Owner Capital', 'BS_CAPITAL', '395000.00', 'CR'),
    ledger('Sundry Creditors', 'BS_CREDITORS', '100000.00', 'CR'),
    ledger('Plant', 'BS_FIXED_ASSET_NET', '300000.00', 'DR'),
    ledger('Cash', 'BS_CASH', '90000.00', 'DR'),
    ledger('Sundry Debtors', 'BS_DEBTORS', '360000.00', 'DR'),
    ledger('Stock in hand', 'STOCK_LEDGER', '70000.00', 'DR'),
    ledger('Sales', 'PL_SALES_GOODS', '1000000.00', 'CR'),
    ledger('Raw material', 'PL_MFG_PURCHASES_RAW', '300000.00', 'DR'),
    ledger('Factory wages', 'PL_MFG_DIRECT_WAGES', '100000.00', 'DR'),
    ledger('Carriage', 'PL_MFG_CARRIAGE_INWARD', '10000.00', 'DR'),
    ledger('Power', 'PL_MFG_POWER_FUEL', '20000.00', 'DR'),
    ledger('Job work', 'PL_MFG_OTHER_DIRECT', '5000.00', 'DR'),
    ledger('Supervisors', 'PL_MFG_INDIRECT_WAGES', '40000.00', 'DR'),
    ledger('Factory rent', 'PL_MFG_FACTORY_RENT', '20000.00', 'DR'),
    ledger('Factory insurance', 'PL_MFG_FACTORY_INSURANCE', '5000.00', 'DR'),
    ledger('Factory fuel', 'PL_MFG_FACTORY_POWER', '15000.00', 'DR'),
    ledger('Factory sundries', 'PL_MFG_FACTORY_GENERAL', '10000.00', 'DR'),
    ledger('Machinery depreciation', 'PL_MFG_DEPRECIATION', '30000.00', 'DR'),
    ledger('Salaries', 'PL_EXP_SALARY_WAGES', '100000.00', 'DR'),
    ledger('Office depreciation', 'PL_EXP_DEPRECIATION', '20000.00', 'DR'),
  ];
  const stockFacts = [
    ['BOOKS_STOCK_OPENING_FINISHED', '0.00'],
    ['BOOKS_STOCK_CLOSING_FINISHED', '40000.00'],
    ['BOOKS_STOCK_OPENING_RAW_MATERIAL', '50000.00'],
    ['BOOKS_STOCK_OPENING_WIP', '20000.00'],
    ['BOOKS_STOCK_CLOSING_RAW_MATERIAL', '60000.00'],
    ['BOOKS_STOCK_CLOSING_WIP', '25000.00'],
  ].map(([code, value], index) => fact(300 + index, code!, value!));
  const manufacturer = () =>
    ({
      books: { ...caseInput().books!, ledgers: manufacturingLedgers },
      facts: [...FACTS.filter((item) => !item.factCode.startsWith('BOOKS_STOCK')), ...stockFacts],
      incomeItems: [
        {
          ...business,
          details: {
            scheme: 'BOOKS',
            natureOfBusiness: '09028',
            netProfitPerBooks: '380000.00',
            bookDepreciation: '50000.00',
            additions: [],
            depreciationBlocks: [{ code: 'PLANT_MACHINERY_GENERAL', openingWdv: '300000.00' }],
          },
        },
      ],
    }) as unknown as Partial<TaxCaseInput>;

  it('writes the manufacturing account and links its cost of goods to the trading account', () => {
    const { draft, unexplained } = lossIssues(manufacturer());
    expect(unexplained).toEqual([]);
    const p = draft.payload;
    expect(at(p, `${ROOT}/ManufacturingAccount/OpeningInventory/TotalDebtsManfctrngAcc`)).toBe(
      625000,
    );
    expect(at(p, `${ROOT}/ManufacturingAccount/OpeningInventory/TotalFactoryOverheads`)).toBe(
      120000,
    );
    expect(at(p, `${ROOT}/ManufacturingAccount/ClosingStock/ClsngStckTotal`)).toBe(85000);
    expect(at(p, `${ROOT}/ManufacturingAccount/CostOfGoodsPrdcd`)).toBe(540000);
    expect(at(p, `${ROOT}/TradingAccount/GoodsCostPrdcdFrmMA`)).toBe(540000);
    expect(at(p, `${ROOT}/TradingAccount/GrossProfitFrmBusProf`)).toBe(500000);
    expect(at(p, `${ROOT}/PARTA_PL/DebitsToPL/PBT`)).toBe(380000);
    // Rule 271: factory plus office depreciation.
    expect(at(p, `${ROOT}/ITR3ScheduleBP/BusinessIncOthThanSpec/DepreciationDebPLCosAct`)).toBe(
      50000,
    );
    expect(checkPortalRules(p)).toEqual([]);
  });

  it('catches a cost of goods produced that does not match the trading account', () => {
    const { draft } = lossIssues(manufacturer());
    const tampered = structuredClone(draft.payload);
    const trading = at(tampered, `${ROOT}/TradingAccount`) as Record<string, number>;
    trading['GoodsCostPrdcdFrmMA'] = (trading['GoodsCostPrdcdFrmMA'] ?? 0) + 5;
    expect(checkPortalRules(tampered).map((violation) => violation.rule)).toEqual(
      expect.arrayContaining([68, 75]),
    );
  });
});
