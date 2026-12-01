import { parseMoney, type Decimal } from '../money';
import type { BooksFinancialStatements } from './statements';
import type { StatementLineCode } from './statement-lines';

const ZERO = parseMoney('0');
const sum = (...values: Decimal[]): Decimal =>
  values.reduce((total, value) => total.plus(value), ZERO);

export interface ViewLine {
  label: string;
  amount: Decimal;
  /** Why a figure is placed where it is, when the trial balance alone cannot decide it. */
  note?: string;
}

export interface ViewSection {
  heading: string;
  lines: ViewLine[];
  total: Decimal;
}

/**
 * The same confirmed trial balance, presented under the heads of Schedule III to the Companies Act
 * as non-corporate entities use it (the ICAI format for non-corporate entities follows those heads).
 * It reorganises the figures of the ITR statements and invents none: every total ties back to them,
 * and a placement the trial balance cannot decide (current against non-current borrowings) is
 * stated beside the figure instead of being guessed quietly.
 */
export interface ScheduleIiiView {
  balanceSheet: {
    equityAndLiabilities: ViewSection[];
    assets: ViewSection[];
    totalEquityAndLiabilities: Decimal;
    totalAssets: Decimal;
    /** True when the two totals are equal. */
    balances: boolean;
  };
  profitAndLoss: {
    revenueFromOperations: Decimal;
    otherIncome: Decimal;
    totalRevenue: Decimal;
    expenses: ViewSection;
    profitBeforeTax: Decimal;
    currentTax: Decimal;
    deferredTax: Decimal;
    profitAfterTax: Decimal;
  };
}

const EMPLOYEE_LINES: StatementLineCode[] = [
  'PL_EXP_SALARY_WAGES',
  'PL_EXP_BONUS',
  'PL_EXP_PF_CONTRIBUTION',
  'PL_EXP_OTHER_FUND_CONTRIBUTION',
  'PL_EXP_OTHER_EMPLOYEE_BENEFITS',
  'PL_EXP_STAFF_WELFARE',
];

function section(heading: string, lines: ViewLine[]): ViewSection {
  return { heading, lines, total: sum(...lines.map((line) => line.amount)) };
}

export function scheduleIiiView(statements: BooksFinancialStatements): ScheduleIiiView {
  const bs = statements.balanceSheet;
  const pl = statements.profitAndLoss;
  const trading = statements.trading;

  const borrowings = sum(
    bs.loans.securedBank,
    bs.loans.securedOther,
    bs.loans.unsecuredBank,
    bs.loans.unsecuredOther,
  );
  const reserves = sum(bs.reserves.revenue, bs.reserves.capital, bs.reserves.other);
  const inventories = sum(
    bs.inventories.stores,
    bs.inventories.rawMaterial,
    bs.inventories.workInProgress,
    bs.inventories.finishedGoods,
  );
  const currentInvestments = sum(
    bs.investments.tradeEquity,
    bs.investments.tradePreference,
    bs.investments.tradeDebenture,
  );

  const equityAndLiabilities: ViewSection[] = [
    section('Owner funds', [
      { label: 'Capital of proprietor or partners', amount: sum(bs.capital, bs.profitCarried) },
      { label: 'Reserves and surplus', amount: reserves },
    ]),
    section('Non-current liabilities', [
      {
        label: 'Borrowings',
        amount: borrowings,
        note: 'The trial balance does not say which part falls due within a year; classify it before finalising.',
      },
      { label: 'Deferred tax liability (net)', amount: bs.deferredTaxLiability },
      {
        label: 'Advances received from others',
        amount: sum(bs.advances.related, bs.advances.other),
      },
    ]),
    section('Current liabilities', [
      { label: 'Trade payables', amount: bs.currentLiabilities.creditors },
      {
        label: 'Other current liabilities',
        amount: sum(
          bs.currentLiabilities.leaseLiability,
          bs.currentLiabilities.accruedInterest,
          bs.currentLiabilities.other,
        ),
      },
      {
        label: 'Short-term provisions',
        amount: sum(bs.provisions.tax, bs.provisions.employee, bs.provisions.other),
      },
    ]),
  ];

  const assets: ViewSection[] = [
    section('Non-current assets', [
      { label: 'Property, plant and equipment (net block)', amount: bs.netBlock },
      { label: 'Capital work in progress', amount: bs.capitalWorkInProgress },
      {
        label: 'Non-current investments',
        amount: sum(bs.investments.quoted, bs.investments.unquoted),
      },
      { label: 'Deferred tax asset (net)', amount: bs.miscellaneous.deferredTaxAsset },
      { label: 'Miscellaneous expenditure not written off', amount: bs.miscellaneous.expenditure },
      { label: 'Debit balance of profit and loss', amount: bs.miscellaneous.accumulatedLosses },
    ]),
    section('Current assets', [
      { label: 'Current investments', amount: currentInvestments },
      { label: 'Inventories', amount: inventories },
      { label: 'Trade receivables', amount: bs.debtors },
      { label: 'Cash and bank balances', amount: sum(bs.cash, bs.bank) },
      {
        label: 'Short-term loans and advances',
        amount: sum(
          bs.loansAndAdvances.advancesRecoverable,
          bs.loansAndAdvances.deposits,
          bs.loansAndAdvances.revenueAuthorities,
        ),
      },
      { label: 'Other current assets', amount: bs.otherCurrentAssets },
    ]),
  ];

  const totalEquityAndLiabilities = sum(...equityAndLiabilities.map((entry) => entry.total));
  const totalAssets = sum(...assets.map((entry) => entry.total));

  const employee = sum(...EMPLOYEE_LINES.map((code) => pl.expenses[code] ?? ZERO));
  const otherExpenses = pl.operatingExpensesTotal.minus(employee);
  // Cost of sales is what revenue loses before gross profit, so it ties by construction and carries
  // purchases, direct and manufacturing costs and the change in stock together.
  const costOfSales = trading.revenueTotal.minus(trading.grossProfit);
  const expenses = section('Expenses', [
    {
      label: 'Cost of sales (purchases, direct costs and change in stock)',
      amount: costOfSales,
    },
    { label: 'Employee benefit expense', amount: employee },
    { label: 'Finance costs', amount: pl.interest },
    { label: 'Depreciation and amortisation', amount: pl.depreciation },
    { label: 'Other expenses', amount: otherExpenses },
  ]);

  return {
    balanceSheet: {
      equityAndLiabilities,
      assets,
      totalEquityAndLiabilities,
      totalAssets,
      balances: totalEquityAndLiabilities.equals(totalAssets),
    },
    profitAndLoss: {
      revenueFromOperations: trading.revenueTotal,
      otherIncome: pl.otherIncomeTotal,
      totalRevenue: trading.revenueTotal.plus(pl.otherIncomeTotal),
      expenses,
      profitBeforeTax: pl.pbt,
      currentTax: pl.taxCurrent,
      deferredTax: pl.taxDeferred,
      profitAfterTax: pl.pat,
    },
  };
}
