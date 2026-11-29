import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TaxCaseInput } from '@taxsuite/domain';
import { computeTaxCase, createAy202627Bundle, statementsFromInput } from '@taxsuite/tax-engine';
import { CANDIDATE_ITR3_SCHEMA_V1_1, Draft04StructuralValidator } from '@taxsuite/validation';
import { describe, expect, it } from 'vitest';
import { classifyDraftIssues } from './draft-validation';
import { DraftBuilder } from './itr1-ay2026-27';
import { mapBusiness } from './itr3-business';
import { mapStatements } from './itr3-statements';

/**
 * Part A-OI, Schedule BP and the depreciation schedules written from the engine, against the pinned
 * ITR-3 V1.1 schema and the department's arithmetic rules (rule numbers in the test names).
 * Owner-unverified (A-099, A-100).
 */
const CASE_ID = '00000000-0000-4000-8000-0000000000c3';
const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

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

// Profit before tax 80,000: 10,00,000 - 6,00,000 - 2,50,000 - 50,000 - 20,000.
const LEDGERS = [
  ledger('Owner Capital', 'BS_CAPITAL', '420000.00', 'CR'),
  ledger('Bank Loan', 'BS_LOAN_SECURED_BANK', '150000.00', 'CR'),
  ledger('Sundry Creditors', 'BS_CREDITORS', '100000.00', 'CR'),
  ledger('Furniture', 'BS_FIXED_ASSET_NET', '300000.00', 'DR'),
  ledger('Cash', 'BS_CASH', '90000.00', 'DR'),
  ledger('Sundry Debtors', 'BS_DEBTORS', '360000.00', 'DR'),
  ledger('Sales', 'PL_SALES_GOODS', '1000000.00', 'CR'),
  ledger('Purchases', 'PL_PURCHASES', '600000.00', 'DR'),
  ledger('Salaries', 'PL_EXP_SALARY_WAGES', '250000.00', 'DR'),
  ledger('Rent', 'PL_EXP_RENT', '50000.00', 'DR'),
  ledger('Depreciation', 'PL_EXP_DEPRECIATION', '20000.00', 'DR'),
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
  fact(8, 'ITR_DUE_DATE', '2026-07-31'),
  fact(9, 'ITR_FILING_DATE', '2026-07-20'),
  fact(10, 'BOOKS_STOCK_OPENING_FINISHED', '0.00'),
  fact(11, 'BOOKS_STOCK_CLOSING_FINISHED', '0.00'),
  fact(12, 'ACCOUNTING_METHOD', 'MERC'),
  fact(13, 'ACCOUNTING_METHOD_CHANGED', 'N'),
  fact(14, 'STOCK_VALUATION_RAW_MATERIAL', '3'),
  fact(15, 'STOCK_VALUATION_FINISHED_GOODS', '3'),
  fact(16, 'STOCK_VALUATION_METHOD_CHANGED', 'N'),
  fact(17, 'SCHEDULE_TPSA_APPLIES', 'N'),
];

function businessItem(details: Record<string, unknown>) {
  return {
    id: ID(2),
    headCode: 'BUSINESS_PROFESSION',
    sourceName: 'Traders',
    grossAmount: '0.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: {
      scheme: 'BOOKS',
      natureOfBusiness: '09028',
      netProfitPerBooks: '80000.00',
      bookDepreciation: '20000.00',
      ...details,
    },
  };
}

function caseInput(details: Record<string, unknown>, extra: Partial<TaxCaseInput> = {}) {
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
    incomeItems: [businessItem(details)],
    capitalTransactions: [],
    deductions: [],
    credits: [],
    losses: [],
    elections: [{ id: ID(903), electionCode: 'REGIME_PREFERENCE', selectedValue: 'NEW_REGIME' }],
    accountingSnapshotRefs: [],
    books: {
      importId: ID(904),
      snapshotSha256: 'd'.repeat(64),
      companyName: 'Synthetic Traders (test)',
      periodStart: '2025-04-01',
      periodEnd: '2026-03-31',
      ledgers: LEDGERS,
    },
    ...extra,
  } as unknown as TaxCaseInput;
}

function run(details: Record<string, unknown>, extra: Partial<TaxCaseInput> = {}) {
  const input = caseInput(details, extra);
  const computation = computeTaxCase({
    input,
    rules: createAy202627Bundle(),
    engineVersion: '0.1.0',
    computedAt: '2026-06-01T10:00:00Z',
    mode: 'FINAL',
    snapshot: { id: ID(905), sha256: 'a'.repeat(64), confirmed: true },
  });
  const b = new DraftBuilder(true);
  const built = statementsFromInput(input)!;
  const statements = mapStatements(b, '/ITR/ITR3', built.statements);
  const result = mapBusiness(b, '/ITR/ITR3', {
    input,
    computation,
    statements,
    otherIncomeCreditedToPl: 0,
  });
  return { b, result, payload: b.payload, computation };
}

function at<T = number>(payload: unknown, pointer: string): T {
  let cursor: unknown = payload;
  for (const key of pointer.split('/').filter(Boolean)) {
    cursor = (cursor as Record<string, unknown> | undefined)?.[key];
  }
  return cursor as T;
}

const BP = '/ITR/ITR3/ITR3ScheduleBP/BusinessIncOthThanSpec';
const OI = '/ITR/ITR3/PARTA_OI';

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

const BUSINESS = {
  additions: [
    { section: 'S40A_3', amount: '25000.00' },
    { section: 'S43B', amount: '10000.00' },
  ],
  deductions: [{ section: 'S43B_PAID', amount: '4000.00' }],
  depreciationBlocks: [{ code: 'FURNITURE_FITTINGS', openingWdv: '300000.00' }],
};

describe('ITR-3 Schedule BP and Part A-OI from the engine', () => {
  it('adds the schedule exactly as the engine does (rules 244 to 262, 269)', () => {
    const { payload, result, computation } = run(BUSINESS);
    expect(computation.incomeByHead['BUSINESS_PROFESSION']).toBe('101000.00');
    expect(result.withheld).toBe(false);
    expect(at(payload, `${BP}/ProfBfrTaxPL`)).toBe(80000);
    expect(at(payload, `${BP}/BalancePLOthThanSpecBus`)).toBe(80000);
    expect(at(payload, `${BP}/DepreciationDebPLCosAct`)).toBe(20000);
    expect(at(payload, `${BP}/DepreciationAllowITAct32/TotDeprAllowITAct`)).toBe(30000);
    expect(at(payload, `${BP}/AdjustPLAfterDeprOthSpecInc`)).toBe(70000);
    expect(at(payload, `${BP}/TotAfterAddToPLDeprOthSpecInc`)).toBe(35000);
    expect(at(payload, `${BP}/TotDeductionAmts`)).toBe(4000);
    expect(at(payload, `${BP}/PLAftAdjDedBusOthThanSpec`)).toBe(101000);
    expect(at(payload, '/ITR/ITR3/ITR3ScheduleBP/IncChrgUnHdProftGain')).toBe(101000);
    expect(result.incomeChargeable).toBe(101000);
  });

  it('links Schedule BP to Part A-OI (rules 251 to 255, 259, 260)', () => {
    const { payload } = run(BUSINESS);
    expect(at(payload, `${OI}/AmtDisallUs40A/AmtGT20kCash`)).toBe(25000);
    expect(at(payload, `${OI}/AmtDisallUs40A/TotAmtDisallUs40A`)).toBe(25000);
    expect(at(payload, `${BP}/AmtDebPLDisallowUs40A`)).toBe(25000);
    expect(at(payload, `${OI}/AmtDisall43B/AmtUs43B/TotAmtUs43b`)).toBe(10000);
    expect(at(payload, `${BP}/AmtDebPLDisallowUs43B`)).toBe(10000);
    expect(at(payload, `${OI}/AmtDisallUs43BPyNowAll/AmtUs43B/TotAmtUs43b`)).toBe(4000);
    expect(at(payload, `${BP}/AmtDisallUs43BNowAllow`)).toBe(4000);
  });

  it('writes the depreciation schedule and its summary (rules 304 to 308, 316 to 321, 325 to 337)', () => {
    const { payload } = run(BUSINESS);
    const row = '/ITR/ITR3/ScheduleDOA/FurnitureFittings/Rate10/DepreciationDetail';
    expect(at(payload, `${row}/WDVFirstDay`)).toBe(300000);
    expect(at(payload, `${row}/FullRateDeprAmt`)).toBe(300000);
    expect(at(payload, `${row}/DepreciationAtFullRate`)).toBe(30000);
    expect(at(payload, `${row}/WDVLastDay`)).toBe(270000);
    const summary = '/ITR/ITR3/ScheduleDEP/SummaryFromDeprSch';
    expect(at(payload, `${summary}/FurnitureSummary`)).toBe(30000);
    expect(at(payload, `${summary}/TotalDepreciation`)).toBe(30000);
  });

  it('splits a sale between the full-rate and half-rate additions', () => {
    const { payload } = run({
      depreciationBlocks: [
        {
          code: 'COMPUTERS_SOFTWARE',
          openingWdv: '300000.00',
          additionsHalf: '50000.00',
          saleProceeds: '100000.00',
        },
      ],
    });
    const row = '/ITR/ITR3/ScheduleDPM/PlantMachinery/Rate40/DepreciationDetail';
    expect(at(payload, `${row}/RealizationTotalPeriod`)).toBe(100000);
    expect(at(payload, `${row}/FullRateDeprAmt`)).toBe(200000);
    expect(at(payload, `${row}/HalfRateDeprAmt`)).toBe(50000);
    expect(at(payload, `${row}/TotalDepreciation`)).toBe(90000);
    expect(at(payload, `${row}/WDVLastDay`)).toBe(160000);
  });

  it('reports the questionnaire answers it has no fact for', () => {
    const { b } = run(BUSINESS, { facts: [FACTS[0]!, FACTS[1]!, FACTS[2]!, FACTS[3]!] });
    const missing = b.mapping
      .filter((entry) => entry.status === 'NO_SOURCE')
      .map((entry) => entry.path);
    expect(missing).toEqual(
      expect.arrayContaining([`${OI}/MethodOfAcct`, `${OI}/MethodOfValClgStk/ValFinishedGoods`]),
    );
  });

  it('matches the schema in the sections it writes', () => {
    const { b, payload } = run(BUSINESS);
    const sections = [
      '/ITR/ITR3/PARTA_OI',
      '/ITR/ITR3/ITR3ScheduleBP',
      '/ITR/ITR3/ScheduleDOA',
      '/ITR/ITR3/ScheduleDEP',
      '/ITR/ITR3/ITR3ScheduleUD',
    ];
    const mine = classifyDraftIssues(validator().validate(payload).issues, b.mapping).filter(
      (issue) => sections.some((section) => issue.pointer.startsWith(section)),
    );
    expect(mine).toEqual([]);
  });

  it('maps a loss and unabsorbed depreciation inside the business head', () => {
    const { result, b } = run({
      netProfitPerBooks: '80000.00',
      depreciationBlocks: [{ code: 'FURNITURE_FITTINGS', openingWdv: '3000000.00' }],
    });
    expect(result.withheld).toBe(false);
    expect(result.incomeChargeable).toBeLessThan(0);
    expect(b.mapping.some((entry) => entry.status === 'NO_SOURCE')).toBe(false);
  });
});
