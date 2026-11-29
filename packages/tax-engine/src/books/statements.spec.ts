import { describe, expect, it } from 'vitest';
import { buildBooksStatements, type StatementLedger, type StatementStock } from './statements';

/**
 * Hand-worked checks of the statements builder (assumptions A-095, A-096, owner-unverified). The
 * base set is the synthetic trial balance of the books tests: liabilities 6,50,000 and assets
 * 7,50,000 differ by the year's profit of 1,00,000.
 */
const ledger = (
  ledgerName: string,
  line: string | undefined,
  closingAmount: string,
  closingSide: 'DR' | 'CR',
): StatementLedger => ({ ledgerName, line, closingAmount, closingSide });

const NO_STOCK: StatementStock = {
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

const fixed = (value: { toFixed(places: number): string }) => value.toFixed(2);
const blockers = (result: ReturnType<typeof buildBooksStatements>) =>
  result.issues.filter((issue) => issue.severity === 'BLOCKER').map((issue) => issue.code);

describe('statements from a trial balance', () => {
  it('builds the trading account, profit and loss account and a balancing balance sheet', () => {
    const result = buildBooksStatements({ ledgers: BASE, stock: NO_STOCK });
    expect(fixed(result.trading.revenueTotal)).toBe('1000000.00');
    expect(fixed(result.trading.grossProfit)).toBe('400000.00');
    expect(fixed(result.profitAndLoss.otherIncomeTotal)).toBe('20000.00');
    expect(fixed(result.profitAndLoss.operatingExpensesTotal)).toBe('320000.00');
    expect(fixed(result.profitAndLoss.pbidta)).toBe('100000.00');
    expect(fixed(result.profitAndLoss.pbt)).toBe('100000.00');
    expect(fixed(result.balanceSheet.totalSources)).toBe('650000.00');
    expect(fixed(result.balanceSheet.totalApplications)).toBe('650000.00');
    expect(blockers(result)).toEqual([]);
    expect(result.tieOuts.every((item) => item.passed)).toBe(true);
  });

  it('takes stock from the entry and drops the stock ledger, keeping the balance sheet in balance', () => {
    // Stock ledger 50,000 (the opening value) sits in the trial balance; closing stock is 80,000.
    // Gross profit becomes 10,00,000 + 80,000 - 50,000 - 6,00,000 = 4,30,000.
    const ledgers = [
      ...BASE.filter((item) => item.ledgerName !== 'Owner Capital'),
      ledger('Owner Capital', 'BS_CAPITAL', '450000.00', 'CR'),
      ledger('Closing stock account', 'STOCK_LEDGER', '50000.00', 'DR'),
    ];
    const result = buildBooksStatements({
      ledgers,
      stock: { ...NO_STOCK, openingFinishedGoods: '50000.00', closingFinishedGoods: '80000.00' },
    });
    expect(fixed(result.trading.grossProfit)).toBe('430000.00');
    expect(fixed(result.profitAndLoss.pbt)).toBe('130000.00');
    expect(fixed(result.balanceSheet.totalSources)).toBe('730000.00');
    expect(fixed(result.balanceSheet.totalApplications)).toBe('730000.00');
    expect(blockers(result)).toEqual([]);
  });

  it('says the balance sheet does not balance when stock is missing', () => {
    const ledgers = [
      ...BASE.filter((item) => item.ledgerName !== 'Owner Capital'),
      ledger('Owner Capital', 'BS_CAPITAL', '450000.00', 'CR'),
      ledger('Closing stock account', 'STOCK_LEDGER', '50000.00', 'DR'),
    ];
    const result = buildBooksStatements({ ledgers, stock: NO_STOCK });
    expect(blockers(result)).toContain('BALANCE_SHEET_DOES_NOT_BALANCE');
    expect(fixed(result.balanceSheet.difference)).toBe('50000.00');
  });

  it('blocks a ledger with a balance and no line, a coarse line or not applicable', () => {
    const result = buildBooksStatements({
      ledgers: [
        ...BASE,
        ledger('Mystery', undefined, '10.00', 'DR'),
        ledger('Old style', 'INDIRECT_EXPENSES', '20.00', 'DR'),
        ledger('Parked', 'NOT_APPLICABLE', '30.00', 'DR'),
      ],
      stock: NO_STOCK,
    });
    expect(blockers(result)).toEqual(
      expect.arrayContaining(['LEDGER_UNMAPPED', 'LEDGER_LINE_COARSE', 'LEDGER_NOT_APPLICABLE']),
    );
  });

  it('lets a zero-balance ledger stay unmapped', () => {
    const result = buildBooksStatements({
      ledgers: [...BASE, ledger('Dormant', undefined, '0.00', 'DR')],
      stock: NO_STOCK,
    });
    expect(blockers(result)).toEqual([]);
  });

  it('shows a debtor in credit as a current liability and a creditor in debit as an advance', () => {
    const result = buildBooksStatements({
      ledgers: [
        ledger('Capital', 'BS_CAPITAL', '1200.00', 'CR'),
        ledger('Customer advance', 'BS_DEBTORS', '300.00', 'CR'),
        ledger('Supplier advance', 'BS_CREDITORS', '200.00', 'DR'),
        ledger('Cash', 'BS_CASH', '900.00', 'DR'),
        ledger('Stock', 'BS_OTHER_CURRENT_ASSET', '400.00', 'DR'),
      ],
      stock: NO_STOCK,
    });
    expect(fixed(result.balanceSheet.currentLiabilities.other)).toBe('300.00');
    expect(fixed(result.balanceSheet.loansAndAdvances.advancesRecoverable)).toBe('200.00');
    expect(result.issues.filter((issue) => issue.code === 'LEDGER_RECLASSIFIED')).toHaveLength(2);
    expect(blockers(result)).toEqual([]);
  });

  it('blocks cash in credit, which has nowhere to go', () => {
    const result = buildBooksStatements({
      ledgers: [ledger('Cash', 'BS_CASH', '10.00', 'CR')],
      stock: NO_STOCK,
    });
    expect(blockers(result)).toContain('LEDGER_WRONG_SIDE');
  });

  it('nets drawings against capital and shows a capital in debit as an accumulated loss', () => {
    const netted = buildBooksStatements({
      ledgers: [
        ledger('Capital', 'BS_CAPITAL', '500.00', 'CR'),
        ledger('Drawings', 'BS_CAPITAL', '120.00', 'DR'),
        ledger('Cash', 'BS_CASH', '380.00', 'DR'),
      ],
      stock: NO_STOCK,
    });
    expect(fixed(netted.balanceSheet.capital)).toBe('380.00');
    expect(blockers(netted)).toEqual([]);
    const lost = buildBooksStatements({
      ledgers: [
        ledger('Capital', 'BS_CAPITAL', '100.00', 'CR'),
        ledger('Drawings', 'BS_CAPITAL', '250.00', 'DR'),
        ledger('Creditor', 'BS_CREDITORS', '150.00', 'CR'),
      ],
      stock: NO_STOCK,
    });
    expect(fixed(lost.balanceSheet.miscellaneous.accumulatedLosses)).toBe('150.00');
    expect(fixed(lost.balanceSheet.capital)).toBe('0.00');
  });

  it('splits gross block and accumulated depreciation when both are kept', () => {
    const result = buildBooksStatements({
      ledgers: [
        ledger('Machinery', 'BS_FIXED_ASSET_GROSS', '1000.00', 'DR'),
        ledger('Depreciation reserve', 'BS_ACCUMULATED_DEPRECIATION', '300.00', 'CR'),
        ledger('Capital', 'BS_CAPITAL', '700.00', 'CR'),
      ],
      stock: NO_STOCK,
    });
    expect(fixed(result.balanceSheet.grossBlock)).toBe('1000.00');
    expect(fixed(result.balanceSheet.accumulatedDepreciation)).toBe('300.00');
    expect(fixed(result.balanceSheet.netBlock)).toBe('700.00');
    expect(blockers(result)).toEqual([]);
  });

  it('blocks closing stores, which a stock figure cannot place', () => {
    const result = buildBooksStatements({
      ledgers: BASE,
      stock: { ...NO_STOCK, closingStores: '100.00' },
    });
    expect(blockers(result)).toContain('MANUFACTURING_STOCK_NOT_SUPPORTED');
  });

  it('builds the manufacturing account and carries its cost of goods produced to the trading account', () => {
    // Opening stock 70,000 (raw 50,000, work in progress 20,000) is in the stock ledger.
    // Debits 6,25,000 = 70,000 + 3,00,000 + 1,00,000 + 35,000 + 1,20,000; closing 85,000; cost 5,40,000.
    const ledgers = [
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
    const result = buildBooksStatements({
      ledgers,
      stock: {
        openingFinishedGoods: '0.00',
        closingFinishedGoods: '40000.00',
        openingRawMaterial: '50000.00',
        openingWorkInProgress: '20000.00',
        closingRawMaterial: '60000.00',
        closingWorkInProgress: '25000.00',
        closingStores: '0.00',
      },
    });
    const m = result.manufacturing;
    expect(m.present).toBe(true);
    expect(fixed(m.directExpensesTotal)).toBe('35000.00');
    expect(fixed(m.factoryOverheadsTotal)).toBe('120000.00');
    expect(fixed(m.totalDebits)).toBe('625000.00');
    expect(fixed(m.closingTotal)).toBe('85000.00');
    expect(fixed(m.costOfGoodsProduced)).toBe('540000.00');
    expect(fixed(result.trading.goodsCostProduced)).toBe('540000.00');
    // 10,00,000 + 40,000 - 5,40,000.
    expect(fixed(result.trading.grossProfit)).toBe('500000.00');
    // Office depreciation only; the factory depreciation is inside the cost of goods produced.
    expect(fixed(result.profitAndLoss.depreciation)).toBe('20000.00');
    expect(fixed(result.profitAndLoss.pbt)).toBe('380000.00');
    expect(blockers(result)).toEqual([]);
    expect(result.tieOuts.every((item) => item.passed)).toBe(true);
  });

  it('has an empty manufacturing account when the business does not manufacture', () => {
    const result = buildBooksStatements({ ledgers: BASE, stock: NO_STOCK });
    expect(result.manufacturing.present).toBe(false);
    expect(fixed(result.manufacturing.costOfGoodsProduced)).toBe('0.00');
  });

  it('rejects a malformed stock amount', () => {
    const result = buildBooksStatements({
      ledgers: BASE,
      stock: { ...NO_STOCK, closingFinishedGoods: '-5' },
    });
    expect(blockers(result)).toContain('STOCK_AMOUNT_INVALID');
  });

  it('reports a trial balance whose debits and credits differ', () => {
    const result = buildBooksStatements({
      ledgers: [ledger('Cash', 'BS_CASH', '100.00', 'DR')],
      stock: NO_STOCK,
    });
    const tie = result.tieOuts.find((item) => item.code === 'TRIAL_BALANCE_BALANCED');
    expect(tie?.passed).toBe(false);
    expect(fixed(tie!.difference!)).toBe('100.00');
  });
});
