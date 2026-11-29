import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CANDIDATE_ITR3_SCHEMA_V1_1, Draft04StructuralValidator } from '@taxsuite/validation';
import { buildBooksStatements, type StatementLedger } from '@taxsuite/tax-engine';
import { describe, expect, it } from 'vitest';
import { classifyDraftIssues } from './draft-validation';
import { DraftBuilder } from './itr1-ay2026-27';
import { mapStatements } from './itr3-statements';

/**
 * The ITR-3 statements written from a trial balance, checked against the pinned V1.1 schema and
 * against the arithmetic rules of "ITR 3 - Validation Rules for AY 2026-27" V1.0 (rule numbers in the
 * test names). Owner-unverified (A-093 to A-098).
 */
const ledger = (
  ledgerName: string,
  line: string,
  closingAmount: string,
  closingSide: 'DR' | 'CR',
): StatementLedger => ({ ledgerName, line, closingAmount, closingSide });

const NO_STOCK = {
  openingFinishedGoods: '0.00',
  closingFinishedGoods: '0.00',
  closingRawMaterial: '0.00',
  closingWorkInProgress: '0.00',
  closingStores: '0.00',
};

const BASE: StatementLedger[] = [
  ledger('Owner Capital', 'BS_CAPITAL', '400000.00', 'CR'),
  ledger('Bank Loan', 'BS_LOAN_SECURED_BANK', '150000.00', 'CR'),
  ledger('Sundry Creditors', 'BS_CREDITORS', '100000.00', 'CR'),
  ledger('Furniture', 'BS_FIXED_ASSET_NET', '300000.00', 'DR'),
  ledger('Cash', 'BS_CASH', '90000.00', 'DR'),
  ledger('Sundry Debtors', 'BS_DEBTORS', '360000.00', 'DR'),
  ledger('Sales', 'PL_SALES_GOODS', '1000000.00', 'CR'),
  ledger('Interest Received', 'PL_INCOME_INTEREST', '20000.00', 'CR'),
  ledger('Purchases', 'PL_PURCHASES', '600000.00', 'DR'),
  ledger('Salaries', 'PL_EXP_SALARY_WAGES', '270000.00', 'DR'),
  ledger('Rent', 'PL_EXP_RENT', '50000.00', 'DR'),
];

function map(ledgers: StatementLedger[], stock = NO_STOCK) {
  const statements = buildBooksStatements({ ledgers, stock });
  const b = new DraftBuilder();
  const result = mapStatements(b, '/ITR/ITR3', statements);
  return { b, result, payload: b.payload as Record<string, unknown>, statements };
}

function at<T = number>(payload: unknown, pointer: string): T {
  let cursor: unknown = payload;
  for (const key of pointer.split('/').filter(Boolean)) {
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor as T;
}

const T = '/ITR/ITR3/TradingAccount';
const PL = '/ITR/ITR3/PARTA_PL';
const BS = '/ITR/ITR3/PARTA_BS';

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

describe('ITR-3 statements from a trial balance', () => {
  it('matches the schema in the sections it writes', () => {
    const { b, payload } = map(BASE);
    const result = validator().validate(payload);
    const mine = classifyDraftIssues(result.issues, b.mapping).filter((issue) =>
      [T, PL, BS].some((section) => issue.pointer.startsWith(section)),
    );
    expect(mine).toEqual([]);
  });

  it('carries the profit through the chain to a balanced balance sheet (rules 52, 55, 59, 94)', () => {
    const { payload, result } = map(BASE);
    expect(result.profitBeforeTax).toBe(100000);
    expect(at(payload, `${PL}/DebitsToPL/PBT`)).toBe(100000);
    expect(at(payload, `${BS}/FundSrc/TotFundSrc`)).toBe(650000);
    expect(at(payload, `${BS}/FundApply/TotFundApply`)).toBe(650000);
    expect(result.roundingAbsorbed).toBe(0);
  });

  it('adds the trading account as the portal does (rules 72, 73, 75, 79)', () => {
    const { payload } = map(BASE);
    expect(at(payload, `${T}/TotRevenueFrmOperations`)).toBe(1000000);
    expect(at(payload, `${T}/TardingAccTotCred`)).toBe(1000000);
    expect(at(payload, `${T}/GrossProfitFrmBusProf`)).toBe(400000);
    expect(at(payload, `${PL}/CreditsToPL/GrossProfitTrnsfFrmTrdAcc`)).toBe(400000);
    expect(at(payload, `${PL}/CreditsToPL/TotCreditsToPL`)).toBe(420000);
  });

  it('adds the profit and loss account as the portal does (rules 84, 92, 94, 95, 97)', () => {
    const { payload } = map(BASE);
    expect(at(payload, `${PL}/DebitsToPL/EmployeeComp/TotEmployeeComp`)).toBe(270000);
    expect(at(payload, `${PL}/DebitsToPL/PBIDTA`)).toBe(100000);
    expect(at(payload, `${PL}/TaxProvAppr/ProfitAfterTax`)).toBe(100000);
    expect(at(payload, `${PL}/TaxProvAppr/ProprietorAccBalTrf`)).toBe(100000);
  });

  it('adds the balance sheet as the portal does (rules 53 to 59)', () => {
    const { payload } = map(BASE);
    const funds = `${BS}/FundSrc/PropFund`;
    expect(at(payload, `${funds}/PropCap`)).toBe(500000);
    expect(at(payload, `${funds}/TotPropFund`)).toBe(500000);
    expect(at(payload, `${BS}/FundSrc/LoanFunds/TotLoanFund`)).toBe(150000);
    const current = `${BS}/FundApply/CurrAssetLoanAdv`;
    expect(at(payload, `${current}/CurrAsset/TotCurrAsset`)).toBe(450000);
    expect(at(payload, `${current}/CurrLiabilitiesProv/TotCurrLiabilitiesProvision`)).toBe(100000);
    expect(at(payload, `${current}/NetCurrAsset`)).toBe(350000);
    expect(at(payload, `${BS}/FundApply/FixedAsset/TotFixedAsset`)).toBe(300000);
  });

  it('absorbs a rounding difference in the capital and says so', () => {
    const ledgers = [
      ledger('Capital', 'BS_CAPITAL', '1000.50', 'CR'),
      ledger('Cash', 'BS_CASH', '500.40', 'DR'),
      ledger('Other asset', 'BS_OTHER_CURRENT_ASSET', '500.10', 'DR'),
    ];
    const { b, payload } = map(ledgers);
    expect(at(payload, `${BS}/FundSrc/TotFundSrc`)).toBe(
      at(payload, `${BS}/FundApply/TotFundApply`),
    );
    const entry = b.mapping.find(
      (item) =>
        item.path === `${BS}/FundSrc/PropFund/PropCap` && item.note?.includes('rounding') === true,
    );
    expect(entry).toBeDefined();
  });

  it('writes stock through the trading account and the inventories', () => {
    const ledgers = [
      ...BASE.filter((item) => item.ledgerName !== 'Owner Capital'),
      ledger('Owner Capital', 'BS_CAPITAL', '450000.00', 'CR'),
      ledger('Closing stock account', 'STOCK_LEDGER', '50000.00', 'DR'),
    ];
    const { payload } = map(ledgers, {
      ...NO_STOCK,
      openingFinishedGoods: '50000.00',
      closingFinishedGoods: '80000.00',
    });
    expect(at(payload, `${T}/OpngStckOfFinishedStcks`)).toBe(50000);
    expect(at(payload, `${T}/ClsngStckOfFinishedStcks`)).toBe(80000);
    expect(at(payload, `${T}/GrossProfitFrmBusProf`)).toBe(430000);
    expect(
      at(payload, `${BS}/FundApply/CurrAssetLoanAdv/CurrAsset/Inventories/FinOrTradGood`),
    ).toBe(80000);
  });

  it('shows other direct expenses and other expenses as one row each', () => {
    const ledgers = [
      ...BASE,
      ledger('Freight in', 'PL_OTHER_DIRECT_EXPENSES', '1000.00', 'DR'),
      ledger('Sundry', 'PL_EXP_OTHER', '2000.00', 'DR'),
      ledger('Owner Capital 2', 'BS_CAPITAL', '3000.00', 'CR'),
    ];
    const { payload } = map(ledgers);
    expect(at(payload, `${T}/OtherIncDtls`)).toEqual([
      { NatureOfIncome: 'Other direct expenses', Amount: 1000 },
    ]);
    expect(at(payload, `${PL}/DebitsToPL/OtherExpenses`)).toBe(2000);
  });

  it('reports a bad-debt total of one lakh or more as a gap', () => {
    const ledgers = [
      ...BASE,
      ledger('Bad debts', 'PL_EXP_BAD_DEBTS', '150000.00', 'DR'),
      ledger('Owner Capital 2', 'BS_CAPITAL', '150000.00', 'CR'),
    ];
    const { b } = map(ledgers);
    expect(
      b.mapping.some(
        (entry) => entry.path.endsWith('/BadDebtAmtDtls') && entry.status === 'NO_SOURCE',
      ),
    ).toBe(true);
  });
});
