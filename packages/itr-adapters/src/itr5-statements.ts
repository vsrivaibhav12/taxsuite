import type { BooksFinancialStatements, Decimal } from '@taxsuite/tax-engine';
import type { DraftBuilder } from './itr1-ay2026-27';
import { ITR5_ZERO_SKELETON } from './itr5-skeleton.generated';
import { Statement, mapTradingAndManufacturing, round, total } from './itr3-statements';

/**
 * Writes the trading account, profit and loss account and balance sheet of ITR-5 from the
 * statements built out of the confirmed trial balance (assumptions A-127 to A-129, owner-unverified).
 *
 * The manufacturing and trading accounts are shared with ITR-3. The profit and loss account and
 * balance sheet follow the ITR-5 layout: expenses sit under DebitsToPL/DebitPlAcnt, partner
 * remuneration has its own line (SalRemuneration) and partner interest its own (ResPartners), and
 * the capital is the partners' fund. The trial balance has no separate line codes for partner
 * remuneration or partner interest, so the partner amounts come from the firm's partner records and
 * are carved out of the salaries line and the interest total, never added on top (A-127).
 */
export interface PartnerAmounts {
  /** Remuneration debited to the partners, from the firm's partner records. */
  remuneration: Decimal;
  /** Interest on capital debited to the partners, from the firm's partner records. */
  interest: Decimal;
}

export interface Itr5StatementMappingResult {
  profitBeforeTax: number;
  /** Depreciation debited: the profit and loss account's and the factory's (Schedule BP's book depreciation). */
  depreciation: number;
  roundingAbsorbed: number;
  /** Whole-rupee partner remuneration written to SalRemuneration (rule 165 compares it to Part A-General 2). */
  partnerRemuneration: number;
  partnerInterest: number;
}

export function mapStatementsItr5(
  b: DraftBuilder,
  base: string,
  statements: BooksFinancialStatements,
  partners: PartnerAmounts,
): Itr5StatementMappingResult {
  const source = 'confirmed trial balance (statements builder)';
  for (const section of ['TradingAccount', 'PARTA_PL', 'PARTA_BS']) {
    b.set(
      `${base}/${section}`,
      structuredClone(ITR5_ZERO_SKELETON[section]),
      'MAPPED_DERIVED',
      'schema-required amounts default to zero',
    );
  }
  const { profitAndLoss: pl, balanceSheet: bs } = statements;
  const { factoryDepreciation, grossProfit } = mapTradingAndManufacturing(
    b,
    base,
    statements,
    ITR5_ZERO_SKELETON as unknown as { ManufacturingAccount: unknown },
    { key: 'OtherDirectExpenses', natureKey: 'NatureOfDirectExpense' },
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

  const d = 'DebitsToPL/DebitPlAcnt';
  const partnerRemuneration = round(partners.remuneration);
  const partnerInterest = round(partners.interest);
  const line = (code: keyof typeof pl.expenses): Decimal | undefined => pl.expenses[code];
  const expense = (relative: string, code: keyof typeof pl.expenses): number => {
    const value = line(code);
    return value === undefined ? p.put(relative, 0) : p.amount(relative, value);
  };
  let operating = 0;
  operating += expense(`${d}/Freight`, 'PL_EXP_FREIGHT');
  operating += expense(`${d}/ConsumptionOfStores`, 'PL_EXP_STORES');
  operating += expense(`${d}/PowerFuel`, 'PL_EXP_POWER_FUEL');
  operating += expense(`${d}/RentExpdr`, 'PL_EXP_RENT');
  operating += expense(`${d}/RepairsBldg`, 'PL_EXP_REPAIRS_BUILDING');
  operating += expense(`${d}/RepairMach`, 'PL_EXP_REPAIRS_MACHINERY');

  const employee = `${d}/EmployeeComp`;
  // Partner remuneration is carved out of the salaries line (A-127).
  const salariesBooked = round(line('PL_EXP_SALARY_WAGES') ?? round0());
  const carved = Math.min(partnerRemuneration, salariesBooked);
  if (carved < partnerRemuneration) {
    b.gap(
      `${base}/PARTA_PL/${d}/SalRemuneration`,
      'NO_SOURCE',
      'partner records against the trial balance',
      `Partner remuneration ${partnerRemuneration} is more than the salaries and wages ledgers (${salariesBooked}); map the partner remuneration ledger to the salaries line`,
    );
  }
  const salaries = p.put(
    `${employee}/SalsWages`,
    salariesBooked - carved,
    carved > 0 ? 'salaries and wages less the partner remuneration shown on its own line' : undefined,
  );
  const bonus = expense(`${employee}/Bonus`, 'PL_EXP_BONUS');
  const providentFund = expense(`${employee}/ContToPF`, 'PL_EXP_PF_CONTRIBUTION');
  const otherFund = expense(`${employee}/ContToOthFund`, 'PL_EXP_OTHER_FUND_CONTRIBUTION');
  const otherBenefits = expense(`${employee}/OthEmpBenftExpdr`, 'PL_EXP_OTHER_EMPLOYEE_BENEFITS');
  operating += p.put(
    `${employee}/TotEmployeeComp`,
    total(salaries, bonus, providentFund, otherFund, otherBenefits),
  );
  operating += p.put(`${d}/SalRemuneration`, carved);

  const insurance = expense(`${d}/Insurances/OthInsur`, 'PL_EXP_INSURANCE');
  operating += p.put(`${d}/Insurances/TotInsurances`, insurance);
  operating += expense(`${d}/StaffWelfareExp`, 'PL_EXP_STAFF_WELFARE');
  operating += expense(`${d}/Entertainment`, 'PL_EXP_ENTERTAINMENT');
  operating += expense(`${d}/Advertisement`, 'PL_EXP_ADVERTISEMENT');
  const commission = expense(`${d}/CommissionExpdrDtls/Others`, 'PL_EXP_COMMISSION');
  operating += p.put(`${d}/CommissionExpdrDtls/Total`, commission);
  const royalty = expense(`${d}/RoyalityDtls/Others`, 'PL_EXP_ROYALTY');
  operating += p.put(`${d}/RoyalityDtls/Total`, royalty);
  const professional = expense(`${d}/ProfessionalConstDtls/Others`, 'PL_EXP_PROFESSIONAL_FEES');
  operating += p.put(`${d}/ProfessionalConstDtls/Total`, professional);
  operating += expense(`${d}/TravelExp`, 'PL_EXP_TRAVEL');
  operating += expense(`${d}/TelephoneExp`, 'PL_EXP_TELEPHONE');
  const ratesTaxes = expense(
    `${d}/RatesTaxesPays/ExciseCustomsVAT/OthDutyTaxCess`,
    'PL_EXP_RATES_TAXES',
  );
  operating += p.put(`${d}/RatesTaxesPays/ExciseCustomsVAT/TotExciseCustomsVAT`, ratesTaxes);
  operating += expense(`${d}/AuditFee`, 'PL_EXP_AUDIT_FEE');
  operating += expense(`${d}/Donation`, 'PL_EXP_DONATION');
  const badDebts = expense(`${d}/BadDebtDtls/OthersAmtLt1Lakh`, 'PL_EXP_BAD_DEBTS');
  if (badDebts >= 100000) {
    b.gap(
      `${base}/PARTA_PL/${d}/BadDebtDtls/BadDebtAmtDtls`,
      'NO_SOURCE',
      'bad debts of one lakh rupees or more',
      'The form wants each such debt with the debtor PAN; the trial balance has the total only',
    );
  }
  operating += p.put(`${d}/BadDebtDtls/BadDebt`, badDebts);
  operating += expense(`${d}/ProvForBadDoubtDebt`, 'PL_EXP_BAD_DEBT_PROVISION');
  const otherExpenses = expense(`${d}/OtherExpenses`, 'PL_EXP_OTHER');
  if (otherExpenses !== 0) {
    b.set(
      `${base}/PARTA_PL/${d}/OtherExpensesDtls`,
      [{ ExpenseNature: 'Other expenses', Amount: otherExpenses }],
      'MAPPED_DERIVED',
      source,
      'one row for every indirect expense ledger without a finer line',
    );
  }
  operating += otherExpenses;
  const pbidta = p.put(`${d}/PBIDTA`, credits - operating);

  // Interest: the partners' share on its own line (rule 122 adds the four rows to the total).
  const interestTotal = round(pl.interest);
  const interestToPartners = Math.min(partnerInterest, interestTotal);
  if (interestToPartners < partnerInterest) {
    b.gap(
      `${base}/PARTA_PL/${d}/InterestExpdrtDtls/ResPartners`,
      'NO_SOURCE',
      'partner records against the trial balance',
      `Partner interest ${partnerInterest} is more than the interest ledgers (${interestTotal}); map the partner interest ledger to the interest line`,
    );
  }
  p.put(`${d}/InterestExpdrtDtls/ResPartners`, interestToPartners);
  p.put(
    `${d}/InterestExpdrtDtls/ResOthers`,
    interestTotal - interestToPartners,
    'all other interest is taken as paid to residents (A-127)',
  );
  const interest = p.put(`${d}/InterestExpdrtDtls/InterestExpdr`, interestTotal);
  const depreciation = p.amount(`${d}/DepreciationAmort`, pl.depreciation);
  const profitBeforeTax = p.put(`${d}/PBT`, pbidta - interest - depreciation);

  const tax = 'DebitsToPL/TaxProvAppr';
  const currentTax = p.amount(`${tax}/ProvForCurrTax`, pl.taxCurrent);
  const deferredTax = p.amount(`${tax}/ProvDefTax`, pl.taxDeferred);
  const profitAfterTax = p.put(
    `${tax}/ProfitAfterTax`,
    profitBeforeTax - currentTax - deferredTax,
  );
  const brought = p.put(`${tax}/BalBFPrevYr`, 0);
  const available = p.put(`${tax}/AmtAvlAppr`, profitAfterTax + brought);
  const reserves = p.put(`${tax}/Appropriations/TrfToReserves`, 0);
  p.put(`${tax}/PartnerAccBalTrf`, available - reserves);

  // ---- Part A balance sheet.
  const s = new Statement(b, `${base}/PARTA_BS`, source);
  const funds = 'FundSrc/PartnerOrMemberFund';
  const revenueReserve = s.amount(`${funds}/ResrNSurp/RevResr`, bs.reserves.revenue);
  const capitalReserve = s.amount(`${funds}/ResrNSurp/CapResr`, bs.reserves.capital);
  const statutoryReserve = s.put(`${funds}/ResrNSurp/StatResr`, 0);
  const otherReserve = s.amount(`${funds}/ResrNSurp/OthResr`, bs.reserves.other);
  const plBalance = s.put(`${funds}/ResrNSurp/CreditBalOfPLAccount`, 0);
  const reservesTotal = s.put(
    `${funds}/ResrNSurp/TotResrNSurp`,
    total(revenueReserve, capitalReserve, statutoryReserve, otherReserve, plBalance),
  );
  const loans = 'FundSrc/LoanFunds';
  s.put(`${loans}/SecrLoan/ForeignCurrLoan`, 0);
  const securedBank = s.amount(`${loans}/SecrLoan/RupeeLoan/FrmBank`, bs.loans.securedBank);
  const securedOther = s.amount(`${loans}/SecrLoan/RupeeLoan/FrmOthrs`, bs.loans.securedOther);
  const securedRupee = s.put(`${loans}/SecrLoan/RupeeLoan/TotRupeeLoan`, securedBank + securedOther);
  const secured = s.put(`${loans}/SecrLoan/TotSecrLoan`, securedRupee);
  s.put(`${loans}/UnsecrLoan/ForeignCurrencyLoans`, 0);
  const unsecuredBank = s.amount(`${loans}/UnsecrLoan/RupeeLoan/FrmBank`, bs.loans.unsecuredBank);
  s.put(`${loans}/UnsecrLoan/RupeeLoan/FrmPersonSpcfdUs40A2b`, 0);
  const unsecuredOther = s.amount(
    `${loans}/UnsecrLoan/RupeeLoan/FrmOthrs`,
    bs.loans.unsecuredOther,
  );
  const unsecuredRupee = s.put(
    `${loans}/UnsecrLoan/RupeeLoan/TotRupeeLoan`,
    unsecuredBank + unsecuredOther,
  );
  const unsecured = s.put(`${loans}/UnsecrLoan/TotUnSecrLoan`, unsecuredRupee);
  const loanFunds = s.put(`${loans}/TotLoanFund`, secured + unsecured);
  const deferredLiability = s.amount('FundSrc/DeferredTax', bs.deferredTaxLiability);
  const advanceRelated = s.amount('FundSrc/Advances/FrmPersonSpcfdUs40A2b', bs.advances.related);
  const advanceOther = s.amount('FundSrc/Advances/FrmOthers', bs.advances.other);
  const advances = s.put('FundSrc/Advances/TotalAdvances', advanceRelated + advanceOther);
  const capitalBeforeRounding = round(bs.capital.plus(bs.profitCarried));

  const apply = 'FundApply';
  const grossBlock = s.amount(`${apply}/FixedAsset/GrossBlock`, bs.grossBlock);
  const accumulated = s.amount(`${apply}/FixedAsset/Depreciation`, bs.accumulatedDepreciation);
  const netBlock = s.put(`${apply}/FixedAsset/NetBlock`, grossBlock - accumulated);
  const workInProgress = s.amount(`${apply}/FixedAsset/CapWrkProg`, bs.capitalWorkInProgress);
  const fixedAssets = s.put(`${apply}/FixedAsset/TotFixedAsset`, netBlock + workInProgress);

  // Investments: the trial balance's quoted and unquoted holdings are read as listed and unlisted
  // equity (long term); trade investments as short term (A-128).
  const inv = `${apply}/Investments`;
  const listed = s.amount(`${inv}/LongTermInv/EquityInstruments/ListedEquities`, bs.investments.quoted);
  const unlisted = s.amount(
    `${inv}/LongTermInv/EquityInstruments/UnListedEquities`,
    bs.investments.unquoted,
  );
  const longEquity = s.put(`${inv}/LongTermInv/EquityInstruments/Total`, listed + unlisted);
  const longTerm = s.put(`${inv}/LongTermInv/TotLongTermInv`, longEquity);
  const tradeEquity = s.amount(
    `${inv}/ShortTermInv/EquityInstruments/ListedEquities`,
    bs.investments.tradeEquity,
  );
  const shortEquity = s.put(`${inv}/ShortTermInv/EquityInstruments/Total`, tradeEquity);
  const preference = s.amount(`${inv}/ShortTermInv/PreferenceShares`, bs.investments.tradePreference);
  const debenture = s.amount(`${inv}/ShortTermInv/DebenturesOrBonds`, bs.investments.tradeDebenture);
  const shortTerm = s.put(
    `${inv}/ShortTermInv/TotShortTermInv`,
    shortEquity + preference + debenture,
  );
  const investments = s.put(`${inv}/TotInvestments`, longTerm + shortTerm);

  const current = `${apply}/CurrAssetLoanAdv/CurrAsset`;
  const stores = s.amount(`${current}/Inventories/StoresConsumables`, bs.inventories.stores);
  const rawMaterial = s.amount(`${current}/Inventories/RawMatl`, bs.inventories.rawMaterial);
  const inProcess = s.amount(`${current}/Inventories/WorkInProgress`, bs.inventories.workInProgress);
  const finished = s.amount(`${current}/Inventories/FinOrTradGood`, bs.inventories.finishedGoods);
  const inventories = s.put(
    `${current}/Inventories/TotInventries`,
    total(stores, rawMaterial, inProcess, finished),
  );
  const debtors = s.amount(`${current}/SundryDebtorDtls/Others`, bs.debtors);
  const debtorsTotal = s.put(`${current}/SundryDebtorDtls/TotalSundryDebtors`, debtors);
  const cash = s.amount(`${current}/CashOrBankBal/CashinHand`, bs.cash);
  const bank = s.amount(`${current}/CashOrBankBal/BankBal`, bs.bank);
  const cashAndBank = s.put(`${current}/CashOrBankBal/TotCashOrBankBal`, cash + bank);
  const otherCurrent = s.amount(`${current}/OthCurrAsset`, bs.otherCurrentAssets);
  const currentAssets = s.put(
    `${current}/TotCurrAsset`,
    total(inventories, debtorsTotal, cashAndBank, otherCurrent),
  );
  const la = `${apply}/CurrAssetLoanAdv/LoanAdv`;
  const recoverable = s.amount(`${la}/AdvRecoverable`, bs.loansAndAdvances.advancesRecoverable);
  const deposits = s.amount(`${la}/Deposits`, bs.loansAndAdvances.deposits);
  const revenueAuthorities = s.amount(`${la}/BalWithRevAuth`, bs.loansAndAdvances.revenueAuthorities);
  const loansAndAdvances = s.put(`${la}/TotLoanAdv`, recoverable + deposits + revenueAuthorities);
  const assetsAndAdvances = s.put(
    `${apply}/CurrAssetLoanAdv/TotCurrAssetLoanAdv`,
    currentAssets + loansAndAdvances,
  );
  const cl = `${apply}/CurrAssetLoanAdv/CurrLiabilitiesProv`;
  const creditorsOnly = round(bs.currentLiabilities.creditors);
  const otherLiabilities = round(bs.currentLiabilities.other);
  const leased = s.amount(`${cl}/CurrLiabilities/LiabForLeasedAsset`, bs.currentLiabilities.leaseLiability);
  const leasedInterest = s.put(`${cl}/CurrLiabilities/AccrIntonLeasedAsset`, 0);
  const notDue = s.amount(`${cl}/CurrLiabilities/AccrIntNotDue`, bs.currentLiabilities.accruedInterest);
  // The form has no row for other current liabilities (duties and taxes, customer advances), so
  // they join sundry creditors; the totals still tie to the books (as in ITR-3, A-096).
  const creditors = s.put(
    `${cl}/CurrLiabilities/SundryCreditorDtls/Others`,
    creditorsOnly + otherLiabilities,
    otherLiabilities !== 0
      ? 'sundry creditors plus other current liabilities (duties and taxes, customer advances)'
      : undefined,
  );
  const creditorsTotal = s.put(`${cl}/CurrLiabilities/SundryCreditorDtls/TotalSundryCreditors`, creditors);
  const currentLiabilities = s.put(
    `${cl}/CurrLiabilities/TotCurrLiabilities`,
    total(creditorsTotal, leased, leasedInterest, notDue),
  );
  const taxProvision = s.amount(`${cl}/Provisions/ITProvision`, bs.provisions.tax);
  const employeeProvision = s.amount(`${cl}/Provisions/ELSuperAnnGratProvision`, bs.provisions.employee);
  const otherProvision = s.amount(`${cl}/Provisions/OthProvision`, bs.provisions.other);
  const provisions = s.put(
    `${cl}/Provisions/TotProvisions`,
    total(taxProvision, employeeProvision, otherProvision),
  );
  const liabilitiesAndProvisions = s.put(
    `${cl}/TotCurrLiabilitiesProvision`,
    currentLiabilities + provisions,
  );
  const netCurrent = s.put(
    `${apply}/CurrAssetLoanAdv/NetCurrAsset`,
    assetsAndAdvances - liabilitiesAndProvisions,
  );
  const miscellaneous = s.amount(`${apply}/MiscAdjust/MiscExpndr`, bs.miscellaneous.expenditure);
  const deferredAsset = s.amount(`${apply}/MiscAdjust/DefTaxAsset`, bs.miscellaneous.deferredTaxAsset);
  const losses = s.amount(`${apply}/MiscAdjust/AccumultedLosses`, bs.miscellaneous.accumulatedLosses);
  const miscTotal = s.put(`${apply}/MiscAdjust/TotMiscAdjust`, miscellaneous + deferredAsset + losses);
  const totalApplication = s.put(
    `${apply}/TotFundApply`,
    fixedAssets + investments + netCurrent + miscTotal,
  );

  // Sources: the rounding difference (if any) is absorbed in the partners' capital.
  const sourcesWithoutCapital = reservesTotal + loanFunds + deferredLiability + advances;
  const capital = totalApplication - sourcesWithoutCapital;
  const roundingAbsorbed = capital - capitalBeforeRounding;
  s.put(
    `${funds}/PartnerOrMemberCap`,
    capital,
    roundingAbsorbed === 0
      ? undefined
      : `partners' capital plus the year's profit, adjusted by ${roundingAbsorbed} rupee(s) of rounding so that both sides of the balance sheet agree`,
  );
  const partnersFund = s.put(`${funds}/TotPartnerOrMemberFund`, capital + reservesTotal);
  s.put('FundSrc/TotFundSrc', partnersFund + loanFunds + deferredLiability + advances);

  return {
    profitBeforeTax,
    depreciation: depreciation + factoryDepreciation,
    roundingAbsorbed,
    partnerRemuneration: carved,
    partnerInterest: interestToPartners,
  };
}

function round0(): Decimal {
  // A zero Decimal without importing the engine's money module at value level.
  return { toDecimalPlaces: () => ({ toNumber: () => 0 }) } as unknown as Decimal;
}
