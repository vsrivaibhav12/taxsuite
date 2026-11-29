import { formatDecimal, parseMoney, type Decimal } from '../money';
import { STATEMENT_LINES, isStatementLine, type StatementLineCode } from './statement-lines';

const ZERO = parseMoney('0');

/** One ledger of the confirmed trial balance with the line the preparer (or the default) chose. */
export interface StatementLedger {
  ledgerName: string;
  /** Non-negative decimal string. */
  closingAmount: string;
  closingSide: 'DR' | 'CR';
  /** Undefined when nothing decided the line; a non-zero ledger without one blocks. */
  line: string | undefined;
}

/**
 * Stock is valued, not posted, so a trial balance cannot supply it (A-095). Opening and closing
 * finished goods and trading stock go through the trading account; raw material and work in
 * progress go through the manufacturing account (A-115). Closing stores and spares would need a
 * credit to the consumption of stores, which a stock figure cannot place: a non-zero amount blocks.
 */
export interface StatementStock {
  openingFinishedGoods: string;
  closingFinishedGoods: string;
  openingRawMaterial?: string;
  openingWorkInProgress?: string;
  closingRawMaterial: string;
  closingWorkInProgress: string;
  closingStores: string;
}

export interface StatementIssue {
  severity: 'BLOCKER' | 'WARNING';
  code: string;
  message: string;
  ledgerName?: string;
}

export interface StatementTieOut {
  code: string;
  label: string;
  passed: boolean;
  /** The difference that failed the check, absent when it passed. */
  difference?: Decimal;
}

export interface BooksFinancialStatements {
  /** Total per line after reclassification, on the line's normal side (negative when reversed). */
  lines: Partial<Record<StatementLineCode, Decimal>>;
  trading: {
    salesGoods: Decimal;
    salesServices: Decimal;
    professionReceipts: Decimal;
    revenueTotal: Decimal;
    openingStock: Decimal;
    purchases: Decimal;
    carriageInward: Decimal;
    powerFuel: Decimal;
    otherDirect: Decimal;
    directExpensesTotal: Decimal;
    closingStock: Decimal;
    /** Cost of goods produced, transferred from the manufacturing account (zero without one). */
    goodsCostProduced: Decimal;
    grossProfit: Decimal;
  };
  /** Part A manufacturing account (A-115); every figure is zero when the business does not manufacture. */
  manufacturing: {
    openingRawMaterial: Decimal;
    openingWorkInProgress: Decimal;
    openingTotal: Decimal;
    purchases: Decimal;
    directWages: Decimal;
    carriageInward: Decimal;
    powerFuel: Decimal;
    otherDirect: Decimal;
    directExpensesTotal: Decimal;
    indirectWages: Decimal;
    factoryRent: Decimal;
    factoryInsurance: Decimal;
    factoryPower: Decimal;
    factoryGeneral: Decimal;
    depreciation: Decimal;
    factoryOverheadsTotal: Decimal;
    totalDebits: Decimal;
    closingRawMaterial: Decimal;
    closingWorkInProgress: Decimal;
    closingTotal: Decimal;
    /** Total debits less closing stock; negative when the closing stock exceeds the costs. */
    costOfGoodsProduced: Decimal;
    /** True when any manufacturing ledger or stock figure is present. */
    present: boolean;
  };
  profitAndLoss: {
    grossProfit: Decimal;
    otherIncome: Record<
      'rent' | 'commission' | 'dividend' | 'interest' | 'fixedAssetProfit' | 'other',
      Decimal
    >;
    otherIncomeTotal: Decimal;
    totalCredits: Decimal;
    /** Operating expenses by line code, interest and depreciation excluded. */
    expenses: Partial<Record<StatementLineCode, Decimal>>;
    operatingExpensesTotal: Decimal;
    pbidta: Decimal;
    interest: Decimal;
    depreciation: Decimal;
    pbt: Decimal;
    taxCurrent: Decimal;
    taxDeferred: Decimal;
    pat: Decimal;
  };
  balanceSheet: {
    capital: Decimal;
    /** The year's profit after tax, carried to the proprietor's account. */
    profitCarried: Decimal;
    reserves: { revenue: Decimal; capital: Decimal; other: Decimal };
    loans: {
      securedBank: Decimal;
      securedOther: Decimal;
      unsecuredBank: Decimal;
      unsecuredOther: Decimal;
    };
    deferredTaxLiability: Decimal;
    advances: { related: Decimal; other: Decimal };
    totalSources: Decimal;
    grossBlock: Decimal;
    accumulatedDepreciation: Decimal;
    netBlock: Decimal;
    capitalWorkInProgress: Decimal;
    investments: {
      quoted: Decimal;
      unquoted: Decimal;
      tradeEquity: Decimal;
      tradePreference: Decimal;
      tradeDebenture: Decimal;
    };
    inventories: {
      stores: Decimal;
      rawMaterial: Decimal;
      workInProgress: Decimal;
      finishedGoods: Decimal;
    };
    debtors: Decimal;
    cash: Decimal;
    bank: Decimal;
    otherCurrentAssets: Decimal;
    loansAndAdvances: {
      advancesRecoverable: Decimal;
      deposits: Decimal;
      revenueAuthorities: Decimal;
    };
    currentLiabilities: {
      creditors: Decimal;
      leaseLiability: Decimal;
      accruedInterest: Decimal;
      other: Decimal;
    };
    provisions: { tax: Decimal; employee: Decimal; other: Decimal };
    miscellaneous: { expenditure: Decimal; deferredTaxAsset: Decimal; accumulatedLosses: Decimal };
    totalApplications: Decimal;
    /** Sources less applications; zero when the balance sheet balances. */
    difference: Decimal;
  };
  stock: {
    openingFinishedGoods: Decimal;
    closingFinishedGoods: Decimal;
  };
  tieOuts: StatementTieOut[];
  issues: StatementIssue[];
}

/**
 * Lines whose ledgers are netted into one figure (drawings against capital, a refund against its
 * expense). Any other balance-sheet line keeps each ledger apart, because a creditor in debit is an
 * advance, not a smaller creditor.
 */
const NETTED: ReadonlySet<StatementLineCode> = new Set([
  'BS_CAPITAL',
  'BS_RESERVE_REVENUE',
  'BS_RESERVE_CAPITAL',
  'BS_RESERVE_OTHER',
  'BS_FIXED_ASSET_NET',
  'BS_FIXED_ASSET_GROSS',
  'BS_ACCUMULATED_DEPRECIATION',
]);

/** Where a balance on the wrong side belongs instead (assumption A-096). Absent: it blocks. */
const OPPOSITE: Partial<Record<StatementLineCode, StatementLineCode>> = {
  BS_DEBTORS: 'BS_CURRENT_LIABILITY_OTHER',
  BS_CREDITORS: 'BS_ADVANCES_RECOVERABLE',
  BS_BANK: 'BS_LOAN_SECURED_BANK',
  BS_DEPOSITS: 'BS_CURRENT_LIABILITY_OTHER',
  BS_ADVANCES_RECOVERABLE: 'BS_CURRENT_LIABILITY_OTHER',
  BS_OTHER_CURRENT_ASSET: 'BS_CURRENT_LIABILITY_OTHER',
  BS_BALANCE_REVENUE_AUTHORITIES: 'BS_CURRENT_LIABILITY_OTHER',
  BS_CURRENT_LIABILITY_OTHER: 'BS_OTHER_CURRENT_ASSET',
  BS_LOAN_SECURED_BANK: 'BS_ADVANCES_RECOVERABLE',
  BS_LOAN_SECURED_OTHER: 'BS_ADVANCES_RECOVERABLE',
  BS_LOAN_UNSECURED_BANK: 'BS_ADVANCES_RECOVERABLE',
  BS_LOAN_UNSECURED_OTHER: 'BS_ADVANCES_RECOVERABLE',
  BS_ADVANCE_RELATED: 'BS_ADVANCES_RECOVERABLE',
  BS_ADVANCE_OTHER: 'BS_ADVANCES_RECOVERABLE',
  BS_PROVISION_TAX: 'BS_OTHER_CURRENT_ASSET',
  BS_PROVISION_EMPLOYEE: 'BS_OTHER_CURRENT_ASSET',
  BS_PROVISION_OTHER: 'BS_OTHER_CURRENT_ASSET',
};

const sum = (...values: Decimal[]): Decimal =>
  values.reduce((total, value) => total.plus(value), ZERO);

function stockAmount(value: string, field: string, issues: StatementIssue[]): Decimal {
  if (!/^\d{1,15}(\.\d{1,2})?$/.test(value.trim())) {
    issues.push({
      severity: 'BLOCKER',
      code: 'STOCK_AMOUNT_INVALID',
      message: `${field} must be a non-negative amount with at most two decimal places`,
    });
    return ZERO;
  }
  return parseMoney(value.trim());
}

export function buildBooksStatements(args: {
  ledgers: readonly StatementLedger[];
  stock: StatementStock;
}): BooksFinancialStatements {
  const issues: StatementIssue[] = [];
  const lines: Partial<Record<StatementLineCode, Decimal>> = {};
  const add = (code: StatementLineCode, amount: Decimal): void => {
    lines[code] = (lines[code] ?? ZERO).plus(amount);
  };
  const get = (code: StatementLineCode): Decimal => lines[code] ?? ZERO;

  let debits = ZERO;
  let credits = ZERO;
  for (const ledger of args.ledgers) {
    const amount = parseMoney(ledger.closingAmount);
    if (ledger.closingSide === 'DR') debits = debits.plus(amount);
    else credits = credits.plus(amount);
    if (amount.isZero()) continue;
    if (ledger.line === undefined) {
      issues.push({
        severity: 'BLOCKER',
        code: 'LEDGER_UNMAPPED',
        message: `ledger "${ledger.ledgerName}" has a balance of ${formatDecimal(amount)} and no statement line; map it to one`,
        ledgerName: ledger.ledgerName,
      });
      continue;
    }
    if (!isStatementLine(ledger.line)) {
      issues.push({
        severity: 'BLOCKER',
        code: 'LEDGER_LINE_COARSE',
        message: `ledger "${ledger.ledgerName}" is mapped to "${ledger.line}", which is too coarse to place in the statements; map it to a statement line`,
        ledgerName: ledger.ledgerName,
      });
      continue;
    }
    const definition = STATEMENT_LINES[ledger.line];
    if (definition.kind === 'NONE') {
      issues.push({
        severity: 'BLOCKER',
        code: 'LEDGER_NOT_APPLICABLE',
        message: `ledger "${ledger.ledgerName}" has a balance of ${formatDecimal(amount)} but is marked not applicable; a ledger with a balance belongs in the statements`,
        ledgerName: ledger.ledgerName,
      });
      continue;
    }
    if (definition.kind === 'STOCK') continue; // replaced by the stock entered
    const natural = ledger.closingSide === definition.side ? amount : amount.negated();
    if (natural.isNegative() && definition.kind === 'BS' && !NETTED.has(ledger.line)) {
      const target = OPPOSITE[ledger.line];
      if (!target) {
        issues.push({
          severity: 'BLOCKER',
          code: 'LEDGER_WRONG_SIDE',
          message: `ledger "${ledger.ledgerName}" (${definition.label}) is on the ${ledger.closingSide} side, the opposite of its line, and has nowhere to go`,
          ledgerName: ledger.ledgerName,
        });
        continue;
      }
      issues.push({
        severity: 'WARNING',
        code: 'LEDGER_RECLASSIFIED',
        message: `ledger "${ledger.ledgerName}" is on the opposite side for ${definition.label}; shown under ${STATEMENT_LINES[target].label}`,
        ledgerName: ledger.ledgerName,
      });
      add(target, natural.negated());
      continue;
    }
    add(ledger.line, natural);
  }

  // Netted balance-sheet lines that ended on the wrong side.
  if (get('BS_CAPITAL').isNegative()) {
    add('BS_ACCUMULATED_LOSS', get('BS_CAPITAL').negated());
    lines['BS_CAPITAL'] = ZERO;
    issues.push({
      severity: 'WARNING',
      code: 'CAPITAL_NEGATIVE',
      message:
        "the proprietor's capital is a debit after drawings; it is shown as an accumulated loss",
    });
  }
  for (const code of ['BS_RESERVE_REVENUE', 'BS_RESERVE_CAPITAL', 'BS_RESERVE_OTHER'] as const) {
    if (get(code).isNegative()) {
      add('BS_ACCUMULATED_LOSS', get(code).negated());
      lines[code] = ZERO;
    }
  }

  // Stock.
  const stock = {
    openingFinishedGoods: stockAmount(
      args.stock.openingFinishedGoods,
      'opening finished goods',
      issues,
    ),
    closingFinishedGoods: stockAmount(
      args.stock.closingFinishedGoods,
      'closing finished goods',
      issues,
    ),
    closingRawMaterial: stockAmount(args.stock.closingRawMaterial, 'closing raw material', issues),
    closingWorkInProgress: stockAmount(
      args.stock.closingWorkInProgress,
      'closing work in progress',
      issues,
    ),
    closingStores: stockAmount(args.stock.closingStores, 'closing stores', issues),
    openingRawMaterial: stockAmount(
      args.stock.openingRawMaterial ?? '0.00',
      'opening raw material',
      issues,
    ),
    openingWorkInProgress: stockAmount(
      args.stock.openingWorkInProgress ?? '0.00',
      'opening work in progress',
      issues,
    ),
  };
  if (!stock.closingStores.isZero()) {
    issues.push({
      severity: 'BLOCKER',
      code: 'MANUFACTURING_STOCK_NOT_SUPPORTED',
      message:
        'closing stores and spares cannot be placed from a stock figure alone (the consumption of stores would have to fall by the same amount); post the stores in the books or enter zero',
    });
  }

  // Part A manufacturing account (A-115).
  const manufacturing = (() => {
    const purchases = get('PL_MFG_PURCHASES_RAW');
    const directWages = get('PL_MFG_DIRECT_WAGES');
    const carriageInward = get('PL_MFG_CARRIAGE_INWARD');
    const powerFuel = get('PL_MFG_POWER_FUEL');
    const otherDirect = get('PL_MFG_OTHER_DIRECT');
    const directExpensesTotal = sum(carriageInward, powerFuel, otherDirect);
    const indirectWages = get('PL_MFG_INDIRECT_WAGES');
    const factoryRent = get('PL_MFG_FACTORY_RENT');
    const factoryInsurance = get('PL_MFG_FACTORY_INSURANCE');
    const factoryPower = get('PL_MFG_FACTORY_POWER');
    const factoryGeneral = get('PL_MFG_FACTORY_GENERAL');
    const depreciation = get('PL_MFG_DEPRECIATION');
    const factoryOverheadsTotal = sum(
      indirectWages,
      factoryRent,
      factoryInsurance,
      factoryPower,
      factoryGeneral,
      depreciation,
    );
    const openingTotal = stock.openingRawMaterial.plus(stock.openingWorkInProgress);
    const totalDebits = sum(
      openingTotal,
      purchases,
      directWages,
      directExpensesTotal,
      factoryOverheadsTotal,
    );
    const closingTotal = stock.closingRawMaterial.plus(stock.closingWorkInProgress);
    const present =
      !totalDebits.isZero() || !closingTotal.isZero() || !stock.openingRawMaterial.isZero();
    return {
      openingRawMaterial: stock.openingRawMaterial,
      openingWorkInProgress: stock.openingWorkInProgress,
      openingTotal,
      purchases,
      directWages,
      carriageInward,
      powerFuel,
      otherDirect,
      directExpensesTotal,
      indirectWages,
      factoryRent,
      factoryInsurance,
      factoryPower,
      factoryGeneral,
      depreciation,
      factoryOverheadsTotal,
      totalDebits,
      closingRawMaterial: stock.closingRawMaterial,
      closingWorkInProgress: stock.closingWorkInProgress,
      closingTotal,
      costOfGoodsProduced: totalDebits.minus(closingTotal),
      present,
    };
  })();

  const trading = (() => {
    const salesGoods = get('PL_SALES_GOODS');
    const salesServices = get('PL_SALES_SERVICES');
    const professionReceipts = get('PL_PROFESSION_RECEIPTS');
    const purchases = get('PL_PURCHASES');
    const carriageInward = get('PL_CARRIAGE_INWARD');
    const powerFuel = get('PL_POWER_FUEL_DIRECT');
    const otherDirect = get('PL_OTHER_DIRECT_EXPENSES');
    const revenueTotal = sum(salesGoods, salesServices, professionReceipts);
    const directExpensesTotal = sum(carriageInward, powerFuel, otherDirect);
    const grossProfit = revenueTotal
      .plus(stock.closingFinishedGoods)
      .minus(stock.openingFinishedGoods)
      .minus(purchases)
      .minus(directExpensesTotal)
      .minus(manufacturing.costOfGoodsProduced);
    return {
      salesGoods,
      salesServices,
      professionReceipts,
      revenueTotal,
      openingStock: stock.openingFinishedGoods,
      purchases,
      carriageInward,
      powerFuel,
      otherDirect,
      directExpensesTotal,
      closingStock: stock.closingFinishedGoods,
      goodsCostProduced: manufacturing.costOfGoodsProduced,
      grossProfit,
    };
  })();

  const OPERATING_EXPENSES: StatementLineCode[] = [
    'PL_EXP_FREIGHT',
    'PL_EXP_STORES',
    'PL_EXP_POWER_FUEL',
    'PL_EXP_RENT',
    'PL_EXP_REPAIRS_BUILDING',
    'PL_EXP_REPAIRS_MACHINERY',
    'PL_EXP_SALARY_WAGES',
    'PL_EXP_BONUS',
    'PL_EXP_PF_CONTRIBUTION',
    'PL_EXP_OTHER_FUND_CONTRIBUTION',
    'PL_EXP_OTHER_EMPLOYEE_BENEFITS',
    'PL_EXP_INSURANCE',
    'PL_EXP_STAFF_WELFARE',
    'PL_EXP_ENTERTAINMENT',
    'PL_EXP_ADVERTISEMENT',
    'PL_EXP_COMMISSION',
    'PL_EXP_ROYALTY',
    'PL_EXP_PROFESSIONAL_FEES',
    'PL_EXP_TRAVEL',
    'PL_EXP_TELEPHONE',
    'PL_EXP_RATES_TAXES',
    'PL_EXP_AUDIT_FEE',
    'PL_EXP_DONATION',
    'PL_EXP_BAD_DEBTS',
    'PL_EXP_BAD_DEBT_PROVISION',
    'PL_EXP_OTHER',
  ];
  const expenses: Partial<Record<StatementLineCode, Decimal>> = {};
  for (const code of OPERATING_EXPENSES) {
    if (lines[code] !== undefined) expenses[code] = get(code);
  }
  const operatingExpensesTotal = sum(...OPERATING_EXPENSES.map(get));
  const otherIncome = {
    rent: get('PL_INCOME_RENT'),
    commission: get('PL_INCOME_COMMISSION'),
    dividend: get('PL_INCOME_DIVIDEND'),
    interest: get('PL_INCOME_INTEREST'),
    fixedAssetProfit: get('PL_INCOME_FIXED_ASSET_PROFIT'),
    other: get('PL_INCOME_OTHER'),
  };
  const otherIncomeTotal = sum(...Object.values(otherIncome));
  const totalCredits = trading.grossProfit.plus(otherIncomeTotal);
  const pbidta = totalCredits.minus(operatingExpensesTotal);
  const interest = get('PL_EXP_INTEREST');
  const depreciation = get('PL_EXP_DEPRECIATION');
  const pbt = pbidta.minus(interest).minus(depreciation);
  const taxCurrent = get('PL_TAX_CURRENT');
  const taxDeferred = get('PL_TAX_DEFERRED');
  const pat = pbt.minus(taxCurrent).minus(taxDeferred);

  const grossBlock = get('BS_FIXED_ASSET_GROSS').plus(get('BS_FIXED_ASSET_NET'));
  const accumulatedDepreciation = get('BS_ACCUMULATED_DEPRECIATION');
  const netBlock = grossBlock.minus(accumulatedDepreciation);
  const loans = {
    securedBank: get('BS_LOAN_SECURED_BANK'),
    securedOther: get('BS_LOAN_SECURED_OTHER'),
    unsecuredBank: get('BS_LOAN_UNSECURED_BANK'),
    unsecuredOther: get('BS_LOAN_UNSECURED_OTHER'),
  };
  const reserves = {
    revenue: get('BS_RESERVE_REVENUE'),
    capital: get('BS_RESERVE_CAPITAL'),
    other: get('BS_RESERVE_OTHER'),
  };
  const advances = { related: get('BS_ADVANCE_RELATED'), other: get('BS_ADVANCE_OTHER') };
  const capital = get('BS_CAPITAL');
  const totalSources = sum(
    capital,
    pat,
    ...Object.values(reserves),
    ...Object.values(loans),
    get('BS_DEFERRED_TAX_LIABILITY'),
    ...Object.values(advances),
  );
  const investments = {
    quoted: get('BS_INVESTMENT_QUOTED'),
    unquoted: get('BS_INVESTMENT_UNQUOTED'),
    tradeEquity: get('BS_INVESTMENT_TRADE_EQUITY'),
    tradePreference: get('BS_INVESTMENT_TRADE_PREFERENCE'),
    tradeDebenture: get('BS_INVESTMENT_TRADE_DEBENTURE'),
  };
  const inventories = {
    stores: stock.closingStores,
    rawMaterial: stock.closingRawMaterial,
    workInProgress: stock.closingWorkInProgress,
    finishedGoods: stock.closingFinishedGoods,
  };
  const loansAndAdvances = {
    advancesRecoverable: get('BS_ADVANCES_RECOVERABLE'),
    deposits: get('BS_DEPOSITS'),
    revenueAuthorities: get('BS_BALANCE_REVENUE_AUTHORITIES'),
  };
  const currentLiabilities = {
    creditors: get('BS_CREDITORS'),
    leaseLiability: get('BS_LEASE_LIABILITY'),
    accruedInterest: get('BS_ACCRUED_INTEREST'),
    other: get('BS_CURRENT_LIABILITY_OTHER'),
  };
  const provisions = {
    tax: get('BS_PROVISION_TAX'),
    employee: get('BS_PROVISION_EMPLOYEE'),
    other: get('BS_PROVISION_OTHER'),
  };
  const miscellaneous = {
    expenditure: get('BS_MISC_EXPENDITURE'),
    deferredTaxAsset: get('BS_DEFERRED_TAX_ASSET'),
    accumulatedLosses: get('BS_ACCUMULATED_LOSS'),
  };
  const currentAssets = sum(
    ...Object.values(inventories),
    get('BS_DEBTORS'),
    get('BS_CASH'),
    get('BS_BANK'),
    get('BS_OTHER_CURRENT_ASSET'),
  );
  const totalApplications = sum(
    netBlock,
    get('BS_CAPITAL_WORK_IN_PROGRESS'),
    ...Object.values(investments),
    currentAssets,
    ...Object.values(loansAndAdvances),
    ...Object.values(miscellaneous),
  ).minus(sum(...Object.values(currentLiabilities), ...Object.values(provisions)));
  const difference = totalSources.minus(totalApplications);

  const tieOuts: StatementTieOut[] = [];
  const trialDifference = debits.minus(credits);
  tieOuts.push({
    code: 'TRIAL_BALANCE_BALANCED',
    label: 'Debits equal credits in the trial balance',
    passed: trialDifference.isZero(),
    ...(trialDifference.isZero() ? {} : { difference: trialDifference }),
  });
  tieOuts.push({
    code: 'BALANCE_SHEET_BALANCES',
    label: 'Sources of funds equal application of funds',
    passed: difference.isZero(),
    ...(difference.isZero() ? {} : { difference }),
  });
  if (!difference.isZero()) {
    issues.push({
      severity: 'BLOCKER',
      code: 'BALANCE_SHEET_DOES_NOT_BALANCE',
      message: `sources of funds exceed application of funds by ${formatDecimal(difference)}; the usual causes are the stock entered, a ledger placed on the wrong line, or a trial balance already closed for the year`,
    });
  }

  return {
    lines,
    trading,
    manufacturing,
    profitAndLoss: {
      grossProfit: trading.grossProfit,
      otherIncome,
      otherIncomeTotal,
      totalCredits,
      expenses,
      operatingExpensesTotal,
      pbidta,
      interest,
      depreciation,
      pbt,
      taxCurrent,
      taxDeferred,
      pat,
    },
    balanceSheet: {
      capital,
      profitCarried: pat,
      reserves,
      loans,
      deferredTaxLiability: get('BS_DEFERRED_TAX_LIABILITY'),
      advances,
      totalSources,
      grossBlock,
      accumulatedDepreciation,
      netBlock,
      capitalWorkInProgress: get('BS_CAPITAL_WORK_IN_PROGRESS'),
      investments,
      inventories,
      debtors: get('BS_DEBTORS'),
      cash: get('BS_CASH'),
      bank: get('BS_BANK'),
      otherCurrentAssets: get('BS_OTHER_CURRENT_ASSET'),
      loansAndAdvances,
      currentLiabilities,
      provisions,
      miscellaneous,
      totalApplications,
      difference,
    },
    stock: {
      openingFinishedGoods: stock.openingFinishedGoods,
      closingFinishedGoods: stock.closingFinishedGoods,
    },
    tieOuts,
    issues,
  };
}
