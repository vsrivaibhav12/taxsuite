import type { BooksFinancialStatements, Decimal } from '@taxsuite/tax-engine';
import type { DraftBuilder } from './itr1-ay2026-27';
import { ITR3_ZERO_SKELETON } from './itr3-skeleton.generated';

/**
 * Writes the trading account, the profit and loss account and the balance sheet of ITR-3 from the
 * statements built out of the confirmed trial balance (assumptions A-093 to A-098, owner-unverified).
 *
 * The form takes whole rupees. Every leaf is rounded half-up on its own and each total is built from
 * the rounded leaves, so the totals the portal's arithmetic rules re-add always agree. The one
 * difference that rounding can leave between the two sides of the balance sheet is absorbed in the
 * proprietor's capital and reported in the mapping note (A-098).
 */
export const round = (value: Decimal): number => value.toDecimalPlaces(0, 4).toNumber();

interface Leaf {
  path: string;
  value: number;
}

export class Statement {
  readonly leaves: Leaf[] = [];
  constructor(
    private readonly b: DraftBuilder,
    private readonly base: string,
    private readonly source: string,
  ) {}

  /** A leaf from an exact amount: rounded here, so every total below adds rounded leaves. */
  amount(relative: string, value: Decimal): number {
    const rounded = round(value);
    this.put(relative, rounded);
    return rounded;
  }

  /** A total, or any value derived from rounded leaves. */
  put(relative: string, value: number, note?: string): number {
    this.b.set(
      `${this.base}/${relative}`,
      value,
      'MAPPED_DERIVED',
      this.source,
      note ?? 'whole rupees; leaves rounded half-up, totals added from the rounded leaves',
    );
    this.leaves.push({ path: relative, value });
    return value;
  }
}

export const total = (...values: number[]): number => values.reduce((sum, value) => sum + value, 0);

export interface StatementMappingResult {
  /** Profit before tax as the form states it, from rounded leaves; Schedule BP starts from it. */
  profitBeforeTax: number;
  depreciation: number;
  /** Rupees the balance sheet's two sides differed by after rounding, absorbed in capital. */
  roundingAbsorbed: number;
}

export interface TradingMappingResult {
  grossProfit: number;
  factoryDepreciation: number;
}

export interface TradingSkeleton {
  ManufacturingAccount: unknown;
}

/**
 * The manufacturing and trading accounts: identical in ITR-3 and ITR-5 except for the name of the
 * "other direct expenses" array, so both adapters share this mapping.
 */
export function mapTradingAndManufacturing(
  b: DraftBuilder,
  base: string,
  statements: BooksFinancialStatements,
  skeleton: TradingSkeleton,
  otherDirectName: { key: string; natureKey: string },
): TradingMappingResult {
  const source = 'confirmed trial balance (statements builder)';
  const { trading, manufacturing } = statements;
  // ---- Part A manufacturing account (A-115), written only when the books have one.
  let goodsProduced = 0;
  let factoryDepreciation = 0;
  if (manufacturing.present) {
    b.set(
      `${base}/ManufacturingAccount`,
      structuredClone(skeleton.ManufacturingAccount),
      'MAPPED_DERIVED',
      'schema-required amounts default to zero',
    );
    const m = new Statement(b, `${base}/ManufacturingAccount`, source);
    const opening = 'OpeningInventory';
    const openingRaw = m.amount(`${opening}/OpngStckRawMat`, manufacturing.openingRawMaterial);
    const openingWip = m.amount(
      `${opening}/OpngStckWrkinPrgrs`,
      manufacturing.openingWorkInProgress,
    );
    m.put(`${opening}/OpngInvntryTotal`, openingRaw + openingWip);
    const purchasesRaw = m.amount(`${opening}/Purchases`, manufacturing.purchases);
    const directWages = m.amount(`${opening}/DirectWages`, manufacturing.directWages);
    const carriageIn = m.amount(`${opening}/CarriageInward`, manufacturing.carriageInward);
    const powerFuel = m.amount(`${opening}/PowerAndFuel`, manufacturing.powerFuel);
    const otherDirectCost = m.amount(`${opening}/OthDirectExpenses`, manufacturing.otherDirect);
    const directTotal = m.put(
      `${opening}/DirectExpenses`,
      carriageIn + powerFuel + otherDirectCost,
    );
    const overheads = total(
      m.amount(`${opening}/IndirectWages`, manufacturing.indirectWages),
      m.amount(`${opening}/FactoryRentAndRates`, manufacturing.factoryRent),
      m.amount(`${opening}/FactoryInsurance`, manufacturing.factoryInsurance),
      m.amount(`${opening}/FactoryFuelAndPower`, manufacturing.factoryPower),
      m.amount(`${opening}/FactoryGeneralExpenses`, manufacturing.factoryGeneral),
      (factoryDepreciation = m.amount(
        `${opening}/DeprctnOfFactoryMachinery`,
        manufacturing.depreciation,
      )),
    );
    m.put(`${opening}/TotalFactoryOverheads`, overheads);
    const debits = m.put(
      `${opening}/TotalDebtsManfctrngAcc`,
      openingRaw + openingWip + purchasesRaw + directWages + directTotal + overheads,
    );
    const closingRaw = m.amount(
      'ClosingStock/ClsngStckRawMaterial',
      manufacturing.closingRawMaterial,
    );
    const closingWip = m.amount(
      'ClosingStock/ClsngStckWrkInPrgrs',
      manufacturing.closingWorkInProgress,
    );
    m.put('ClosingStock/ClsngStckTotal', closingRaw + closingWip);
    goodsProduced = m.put('CostOfGoodsPrdcd', debits - closingRaw - closingWip);
  }

  // ---- Part A trading account.
  const t = new Statement(b, `${base}/TradingAccount`, source);
  const saleOfGoods = t.amount('SaleOfGoods', trading.salesGoods);
  const saleOfServices = t.amount('SaleOfServices', trading.salesServices);
  const operatingRevenue = t.put('OperatingRevenueTotal', total(saleOfGoods, saleOfServices));
  const salesGross = t.put('SalesGrossReceiptsTotal', operatingRevenue);
  const professionReceipts = t.amount('GrossRcptFromProfession', trading.professionReceipts);
  t.put('ExciseCustomsVAT/TotExciseCustomsVAT', 0);
  const revenueFromOperations = t.put(
    'TotRevenueFrmOperations',
    total(salesGross, professionReceipts),
  );
  const closingStock = t.amount('ClsngStckOfFinishedStcks', trading.closingStock);
  const tradingCredits = t.put('TardingAccTotCred', total(revenueFromOperations, closingStock));
  const openingStock = t.amount('OpngStckOfFinishedStcks', trading.openingStock);
  const purchases = t.amount('Purchases', trading.purchases);
  const carriage = t.amount('CarriageInward', trading.carriageInward);
  const power = t.amount('PowerAndFuel', trading.powerFuel);
  const otherDirect = round(trading.otherDirect);
  if (otherDirect !== 0) {
    b.set(
      `${base}/TradingAccount/${otherDirectName.key}`,
      [{ [otherDirectName.natureKey]: 'Other direct expenses', Amount: otherDirect }],
      'MAPPED_DERIVED',
      source,
      'one row for every direct expense ledger not carriage inward or power and fuel',
    );
  }
  const directExpenses = t.put('DirectExpenses', total(carriage, power, otherDirect));
  t.put('DirectExpensesTotal', directExpenses);
  t.put('DutyTaxPay/ExciseCustomsVAT/TotExciseCustomsVAT', 0);
  if (manufacturing.present) t.put('GoodsCostPrdcdFrmMA', goodsProduced);
  const grossProfit = t.put(
    'GrossProfitFrmBusProf',
    tradingCredits - openingStock - purchases - directExpenses - goodsProduced,
  );


  return { grossProfit, factoryDepreciation };
}

export function mapStatements(
  b: DraftBuilder,
  base: string,
  statements: BooksFinancialStatements,
): StatementMappingResult {
  const source = 'confirmed trial balance (statements builder)';
  // The schema's required amounts start at zero; what the books hold is written over them below.
  for (const section of ['TradingAccount', 'PARTA_PL', 'PARTA_BS']) {
    b.set(
      `${base}/${section}`,
      structuredClone(ITR3_ZERO_SKELETON[section]),
      'MAPPED_DERIVED',
      'schema-required amounts default to zero',
    );
  }
  const { profitAndLoss: pl, balanceSheet: bs } = statements;

  const { grossProfit, factoryDepreciation } = mapTradingAndManufacturing(
    b,
    base,
    statements,
    ITR3_ZERO_SKELETON as unknown as TradingSkeleton,
    { key: 'OtherIncDtls', natureKey: 'NatureOfIncome' },
  );

  // ---- Part A profit and loss account.
  const p = new Statement(b, `${base}/PARTA_PL`, source);
  p.put('CreditsToPL/GrossProfitTrnsfFrmTrdAcc', grossProfit);
  const income = pl.otherIncome;
  const otherIncomeTotal = total(
    p.amount('CreditsToPL/OthIncome/RentInc', income.rent),
    p.amount('CreditsToPL/OthIncome/Comissions', income.commission),
    p.amount('CreditsToPL/OthIncome/Dividends', income.dividend),
    p.amount('CreditsToPL/OthIncome/InterestInc', income.interest),
    p.amount('CreditsToPL/OthIncome/ProfitOnSaleFixedAsset', income.fixedAssetProfit),
    p.amount('CreditsToPL/OthIncome/MiscOthIncome', income.other),
  );
  p.put('CreditsToPL/OthIncome/TotOthIncome', otherIncomeTotal);
  const credits = p.put('CreditsToPL/TotCreditsToPL', grossProfit + otherIncomeTotal);

  const line = (code: keyof typeof pl.expenses): Decimal | undefined => pl.expenses[code];
  const zero = 0;
  const expense = (relative: string, code: keyof typeof pl.expenses): number => {
    const value = line(code);
    return value === undefined ? p.put(relative, zero) : p.amount(relative, value);
  };
  const debits = 'DebitsToPL';
  let operating = 0;
  operating += expense(`${debits}/Freight`, 'PL_EXP_FREIGHT');
  operating += expense(`${debits}/ConsumptionOfStores`, 'PL_EXP_STORES');
  operating += expense(`${debits}/PowerFuel`, 'PL_EXP_POWER_FUEL');
  operating += expense(`${debits}/RentExpdr`, 'PL_EXP_RENT');
  operating += expense(`${debits}/RepairsBldg`, 'PL_EXP_REPAIRS_BUILDING');
  operating += expense(`${debits}/RepairMach`, 'PL_EXP_REPAIRS_MACHINERY');

  const employee = `${debits}/EmployeeComp`;
  const salaries = expense(`${employee}/SalsWages`, 'PL_EXP_SALARY_WAGES');
  const bonus = expense(`${employee}/Bonus`, 'PL_EXP_BONUS');
  const providentFund = expense(`${employee}/ContToPF`, 'PL_EXP_PF_CONTRIBUTION');
  const otherFund = expense(`${employee}/ContToOthFund`, 'PL_EXP_OTHER_FUND_CONTRIBUTION');
  const otherBenefits = expense(`${employee}/OthEmpBenftExpdr`, 'PL_EXP_OTHER_EMPLOYEE_BENEFITS');
  operating += p.put(
    `${employee}/TotEmployeeComp`,
    total(salaries, bonus, providentFund, otherFund, otherBenefits),
  );

  const insurance = expense(`${debits}/Insurances/OthInsur`, 'PL_EXP_INSURANCE');
  operating += p.put(`${debits}/Insurances/TotInsurances`, insurance);
  operating += expense(`${debits}/StaffWelfareExp`, 'PL_EXP_STAFF_WELFARE');
  operating += expense(`${debits}/Entertainment`, 'PL_EXP_ENTERTAINMENT');
  operating += expense(`${debits}/Advertisement`, 'PL_EXP_ADVERTISEMENT');
  const commission = expense(`${debits}/CommissionExpdrDtls/Others`, 'PL_EXP_COMMISSION');
  operating += p.put(`${debits}/CommissionExpdrDtls/Total`, commission);
  const royalty = expense(`${debits}/RoyalityDtls/Others`, 'PL_EXP_ROYALTY');
  operating += p.put(`${debits}/RoyalityDtls/Total`, royalty);
  const professional = expense(
    `${debits}/ProfessionalConstDtls/Others`,
    'PL_EXP_PROFESSIONAL_FEES',
  );
  operating += p.put(`${debits}/ProfessionalConstDtls/Total`, professional);
  operating += expense(`${debits}/TravelExp`, 'PL_EXP_TRAVEL');
  operating += expense(`${debits}/TelephoneExp`, 'PL_EXP_TELEPHONE');
  const ratesTaxes = expense(
    `${debits}/RatesTaxesPays/ExciseCustomsVAT/OthDutyTaxCess`,
    'PL_EXP_RATES_TAXES',
  );
  operating += p.put(`${debits}/RatesTaxesPays/ExciseCustomsVAT/TotExciseCustomsVAT`, ratesTaxes);
  operating += expense(`${debits}/AuditFee`, 'PL_EXP_AUDIT_FEE');
  operating += expense(`${debits}/Donation`, 'PL_EXP_DONATION');
  const badDebts = expense(`${debits}/BadDebtDtls/OthersAmtLt1Lakh`, 'PL_EXP_BAD_DEBTS');
  if (badDebts >= 100000) {
    b.gap(
      `${base}/PARTA_PL/${debits}/BadDebtDtls/BadDebtAmtDtls`,
      'NO_SOURCE',
      'bad debts of one lakh rupees or more',
      'The form wants each such debt with the debtor PAN; the trial balance has the total only',
    );
  }
  p.put(`${debits}/BadDebtDtls/BadDebtAmtDtlsTotal`, 0);
  p.put(`${debits}/BadDebtDtls/OthersPANNotAvlblDtlTotal`, 0);
  operating += p.put(`${debits}/BadDebtDtls/BadDebt`, badDebts);
  operating += expense(`${debits}/ProvForBadDoubtDebt`, 'PL_EXP_BAD_DEBT_PROVISION');
  p.put(`${debits}/OthProvisionsExpdr`, zero);
  const otherExpenses = expense(`${debits}/OtherExpenses`, 'PL_EXP_OTHER');
  if (otherExpenses !== 0) {
    b.set(
      `${base}/PARTA_PL/${debits}/OtherExpensesDtls`,
      [{ ExpenseNature: 'Other expenses', Amount: otherExpenses }],
      'MAPPED_DERIVED',
      source,
      'one row for every indirect expense ledger without a finer line',
    );
  }
  operating += otherExpenses;
  for (const unused of [
    'Hospitality',
    'Conference',
    'SalePromoExp',
    'HotelBoardLodge',
    'ForeignTravelExp',
    'ConveyanceExp',
    'GuestHouseExp',
    'ClubExp',
    'FestivalCelebExp',
    'Scholarship',
    'Gift',
  ]) {
    p.put(`${debits}/${unused}`, zero);
  }
  const pbidta = p.put(`${debits}/PBIDTA`, credits - operating);
  const interest = p.amount(`${debits}/InterestExpdrtDtls/Others`, pl.interest);
  p.put(`${debits}/InterestExpdrtDtls/InterestExpdr`, interest);
  const depreciation = p.amount(`${debits}/DepreciationAmort`, pl.depreciation);
  const profitBeforeTax = p.put(`${debits}/PBT`, pbidta - interest - depreciation);

  const currentTax = p.amount('TaxProvAppr/ProvForCurrTax', pl.taxCurrent);
  const deferredTax = p.amount('TaxProvAppr/ProvDefTax', pl.taxDeferred);
  const profitAfterTax = p.put(
    'TaxProvAppr/ProfitAfterTax',
    profitBeforeTax - currentTax - deferredTax,
  );
  const brought = p.put('TaxProvAppr/BalBFPrevYr', zero);
  const available = p.put('TaxProvAppr/AmtAvlAppr', profitAfterTax + brought);
  const reserves = p.put('TaxProvAppr/TrfToReserves', zero);
  p.put('TaxProvAppr/ProprietorAccBalTrf', available - reserves);

  // ---- Part A balance sheet.
  const s = new Statement(b, `${base}/PARTA_BS`, source);
  const funds = 'FundSrc/PropFund';
  const revenueReserve = s.amount(`${funds}/ResrNSurp/RevResr`, bs.reserves.revenue);
  const capitalReserve = s.amount(`${funds}/ResrNSurp/CapResr`, bs.reserves.capital);
  const statutoryReserve = s.put(`${funds}/ResrNSurp/StatResr`, zero);
  const otherReserve = s.amount(`${funds}/ResrNSurp/OthResr`, bs.reserves.other);
  const reservesTotal = s.put(
    `${funds}/ResrNSurp/TotResrNSurp`,
    total(revenueReserve, capitalReserve, statutoryReserve, otherReserve),
  );
  const loansBase = 'FundSrc/LoanFunds';
  s.put(`${loansBase}/SecrLoan/ForeignCurrLoan`, zero);
  const securedBank = s.amount(`${loansBase}/SecrLoan/RupeeLoan/FrmBank`, bs.loans.securedBank);
  const securedOther = s.amount(`${loansBase}/SecrLoan/RupeeLoan/FrmOthrs`, bs.loans.securedOther);
  const rupeeLoan = s.put(
    `${loansBase}/SecrLoan/RupeeLoan/TotRupeeLoan`,
    securedBank + securedOther,
  );
  const secured = s.put(`${loansBase}/SecrLoan/TotSecrLoan`, rupeeLoan);
  const unsecuredBank = s.amount(`${loansBase}/UnsecrLoan/FrmBank`, bs.loans.unsecuredBank);
  const unsecuredOther = s.amount(`${loansBase}/UnsecrLoan/FrmOthrs`, bs.loans.unsecuredOther);
  const unsecured = s.put(`${loansBase}/UnsecrLoan/TotUnSecrLoan`, unsecuredBank + unsecuredOther);
  const loanFunds = s.put(`${loansBase}/TotLoanFund`, secured + unsecured);
  const deferredLiability = s.amount('FundSrc/DeferredTax', bs.deferredTaxLiability);
  const advanceRelated = s.amount('FundSrc/Advances/FromPrsn', bs.advances.related);
  const advanceOther = s.amount('FundSrc/Advances/FromOthers', bs.advances.other);
  const advances = s.put('FundSrc/Advances/TotalAdvances', advanceRelated + advanceOther);
  const capitalBeforeRounding = round(bs.capital.plus(bs.profitCarried));

  // Application of funds.
  const apply = 'FundApply';
  const grossBlock = s.amount(`${apply}/FixedAsset/GrossBlock`, bs.grossBlock);
  const accumulated = s.amount(`${apply}/FixedAsset/Depreciation`, bs.accumulatedDepreciation);
  const netBlock = s.put(`${apply}/FixedAsset/NetBlock`, grossBlock - accumulated);
  const workInProgress = s.amount(`${apply}/FixedAsset/CapWrkProg`, bs.capitalWorkInProgress);
  const fixedAssets = s.put(`${apply}/FixedAsset/TotFixedAsset`, netBlock + workInProgress);
  const quoted = s.amount(
    `${apply}/Investments/LongTermInv/GovtOthSecQuoted`,
    bs.investments.quoted,
  );
  const unquoted = s.amount(
    `${apply}/Investments/LongTermInv/GovOthSecUnQoted`,
    bs.investments.unquoted,
  );
  const longTerm = s.put(`${apply}/Investments/LongTermInv/TotLongTermInv`, quoted + unquoted);
  const equity = s.amount(`${apply}/Investments/TradeInv/EquityShares`, bs.investments.tradeEquity);
  const preference = s.amount(
    `${apply}/Investments/TradeInv/PreferShares`,
    bs.investments.tradePreference,
  );
  const debenture = s.amount(
    `${apply}/Investments/TradeInv/Debenture`,
    bs.investments.tradeDebenture,
  );
  const trade = s.put(`${apply}/Investments/TradeInv/TotTradeInv`, equity + preference + debenture);
  const investments = s.put(`${apply}/Investments/TotInvestments`, longTerm + trade);

  const current = `${apply}/CurrAssetLoanAdv/CurrAsset`;
  const stores = s.amount(`${current}/Inventories/StoresConsumables`, bs.inventories.stores);
  const rawMaterial = s.amount(`${current}/Inventories/RawMatl`, bs.inventories.rawMaterial);
  const inProcess = s.amount(`${current}/Inventories/StkInProcess`, bs.inventories.workInProgress);
  const finished = s.amount(`${current}/Inventories/FinOrTradGood`, bs.inventories.finishedGoods);
  const inventories = s.put(
    `${current}/Inventories/TotInventries`,
    total(stores, rawMaterial, inProcess, finished),
  );
  const debtors = s.amount(`${current}/SndryDebtors`, bs.debtors);
  const cash = s.amount(`${current}/CashOrBankBal/CashinHand`, bs.cash);
  const bank = s.amount(`${current}/CashOrBankBal/BankBal`, bs.bank);
  const cashAndBank = s.put(`${current}/CashOrBankBal/TotCashOrBankBal`, cash + bank);
  const otherCurrent = s.amount(`${current}/OthCurrAsset`, bs.otherCurrentAssets);
  const currentAssets = s.put(
    `${current}/TotCurrAsset`,
    total(inventories, debtors, cashAndBank, otherCurrent),
  );
  const loansAdvances = `${apply}/CurrAssetLoanAdv/LoanAdv`;
  const recoverable = s.amount(
    `${loansAdvances}/AdvRecoverable`,
    bs.loansAndAdvances.advancesRecoverable,
  );
  const deposits = s.amount(`${loansAdvances}/Deposits`, bs.loansAndAdvances.deposits);
  const revenueAuthorities = s.amount(
    `${loansAdvances}/BalWithRevAuth`,
    bs.loansAndAdvances.revenueAuthorities,
  );
  const loansAndAdvances = s.put(
    `${loansAdvances}/TotLoanAdv`,
    recoverable + deposits + revenueAuthorities,
  );
  const assetsAndAdvances = s.put(
    `${apply}/CurrAssetLoanAdv/TotCurrAssetLoanAdv`,
    currentAssets + loansAndAdvances,
  );
  const liabilities = `${apply}/CurrAssetLoanAdv/CurrLiabilitiesProv`;
  const creditorsOnly = round(bs.currentLiabilities.creditors);
  const leased = s.amount(
    `${liabilities}/CurrLiabilities/LiabForLeasedAsset`,
    bs.currentLiabilities.leaseLiability,
  );
  const leasedInterest = s.put(`${liabilities}/CurrLiabilities/AccrIntonLeasedAsset`, zero);
  const notDue = s.amount(
    `${liabilities}/CurrLiabilities/AccrIntNotDue`,
    bs.currentLiabilities.accruedInterest,
  );
  const otherLiabilities = round(bs.currentLiabilities.other);
  // The form's balance sheet has no row for other current liabilities (duties and taxes such as
  // output GST, advances from customers), so they join sundry creditors. The totals still tie to
  // the books, so this is a derived mapping and not a reason to block the return (assumption,
  // owner-unverified).
  const creditors = s.put(
    `${liabilities}/CurrLiabilities/SundryCred`,
    creditorsOnly + otherLiabilities,
    otherLiabilities !== 0
      ? 'sundry creditors plus other current liabilities (duties and taxes, customer advances)'
      : undefined,
  );
  const currentLiabilities = s.put(
    `${liabilities}/CurrLiabilities/TotCurrLiabilities`,
    total(creditors, leased, leasedInterest, notDue),
  );
  const taxProvision = s.amount(`${liabilities}/Provisions/ITProvision`, bs.provisions.tax);
  const employeeProvision = s.amount(
    `${liabilities}/Provisions/ELSuperAnnGratProvision`,
    bs.provisions.employee,
  );
  const otherProvision = s.amount(`${liabilities}/Provisions/OthProvision`, bs.provisions.other);
  const provisions = s.put(
    `${liabilities}/Provisions/TotProvisions`,
    total(taxProvision, employeeProvision, otherProvision),
  );
  const liabilitiesAndProvisions = s.put(
    `${liabilities}/TotCurrLiabilitiesProvision`,
    currentLiabilities + provisions,
  );
  const netCurrent = s.put(
    `${apply}/CurrAssetLoanAdv/NetCurrAsset`,
    assetsAndAdvances - liabilitiesAndProvisions,
  );
  const miscellaneous = s.amount(`${apply}/MiscAdjust/MiscExpndr`, bs.miscellaneous.expenditure);
  const deferredAsset = s.amount(
    `${apply}/MiscAdjust/DefTaxAsset`,
    bs.miscellaneous.deferredTaxAsset,
  );
  const losses = s.amount(
    `${apply}/MiscAdjust/AccumaltedLosses`,
    bs.miscellaneous.accumulatedLosses,
  );
  const miscTotal = s.put(
    `${apply}/MiscAdjust/TotMiscAdjust`,
    miscellaneous + deferredAsset + losses,
  );
  const totalApplication = s.put(
    `${apply}/TotFundApply`,
    fixedAssets + investments + netCurrent + miscTotal,
  );

  // Sources, with the rounding difference (if any) absorbed in the proprietor's capital.
  const sourcesWithoutCapital = reservesTotal + loanFunds + deferredLiability + advances;
  const capital = totalApplication - sourcesWithoutCapital;
  const roundingAbsorbed = capital - capitalBeforeRounding;
  s.put(
    `${funds}/PropCap`,
    capital,
    roundingAbsorbed === 0
      ? undefined
      : `proprietor's capital plus the year's profit, adjusted by ${roundingAbsorbed} rupee(s) of rounding so that both sides of the balance sheet agree (A-098)`,
  );
  const proprietorFund = s.put(`${funds}/TotPropFund`, capital + reservesTotal);
  s.put('FundSrc/TotFundSrc', proprietorFund + loanFunds + deferredLiability + advances);

  // Schedule BP's depreciation debited is the factory's and the profit and loss account's (rule 271).
  return { profitBeforeTax, depreciation: depreciation + factoryDepreciation, roundingAbsorbed };
}
