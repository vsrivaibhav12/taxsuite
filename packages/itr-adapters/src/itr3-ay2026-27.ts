import type { TaxCaseInput } from '@taxsuite/domain';
import { parseMoney, portalTaxChain, statementsFromInput } from '@taxsuite/tax-engine';
import {
  DraftBuilder,
  ITR1_AY2026_27_ADAPTER_VERSION,
  mapIdentity,
  type ItrDraftInput,
  type ItrDraftResult,
} from './itr1-ay2026-27';
import { mapHouseProperty } from './itr1-ay2026-27';
import { mapOtherSourcesSchedule, mapSalarySchedule } from './itr-heads';
import { mapCapitalGains } from './itr2-capital-gains';
import { mapScheduleVia } from './itr-via';
import { mapTaxesPaidSchedules } from './itr-taxes-paid';
import { mapBusiness } from './itr3-business';
import { mapBusinessLosses, type LossMappingResult } from './itr3-losses';
import { ITR3_ZERO_SKELETON } from './itr3-skeleton.generated';
import { mapStatements } from './itr3-statements';
import { toDecimal, toNumber } from './rupee';

/**
 * ITR-3 (AY 2026-27) draft mapper for a resident individual whose only income is from a business
 * or profession on regular books of account (assumptions A-093 to A-101, owner-unverified).
 *
 * The balance sheet, trading account and profit and loss account come from the confirmed trial
 * balance; Part A-OI, Schedule BP and the depreciation schedules from the engine. Salary, house
 * property, other sources and capital gains are not built for ITR-3: when the case has any, their
 * amounts are carried in Part B-TI and a gap says their schedules are missing. Loss set-off
 * (CYLA, BFLA, CFL) is withheld the same way. Anything the case cannot source (residential status
 * and the other questionnaire answers, the audit answers) is a gap, never an invented value.
 */
export const ITR3_AY2026_27_ADAPTER_VERSION = ITR1_AY2026_27_ADAPTER_VERSION;

const AUDIT_DUE_DATES = ['2026-08-31', '2026-10-31', '2026-11-30'];

function fact(input: TaxCaseInput, code: string): unknown {
  return input.facts.find((item) => item.factCode === code && item.status === 'CONFIRMED')?.value;
}

export function buildItr3Ay2026_27Draft(request: ItrDraftInput): ItrDraftResult {
  const { input, computation } = request;
  const b = new DraftBuilder(request.wholeRupeeRounding === true);
  const base = '/ITR/ITR3';
  const gen = `${base}/PartA_GEN1`;
  const detail = computation.selectedRegimeDetail;
  const s = (value: ReturnType<typeof parseMoney>): string => value.toFixed(2);

  b.set(`${base}/Form_ITR3/FormName`, 'ITR-3', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR3/Description`, 'FORM ITR-3', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR3/AssessmentYear`, '2026', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR3/SchemaVer`, 'Ver1.0', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR3/FormVer`, 'Ver1.0', 'MAPPED_DIRECT', 'schema constant');

  const software = request.softwareIdentity;
  if (software) {
    const info = `${base}/CreationInfo`;
    b.set(`${info}/SWVersionNo`, software.swVersionNo, 'MAPPED_DIRECT', 'firm software identity');
    b.set(`${info}/SWCreatedBy`, software.swCreatedBy, 'MAPPED_DIRECT', 'firm software identity');
    b.set(
      `${info}/JSONCreatedBy`,
      software.jsonCreatedBy,
      'MAPPED_DIRECT',
      'firm software identity',
    );
    b.set(
      `${info}/JSONCreationDate`,
      software.jsonCreationDate,
      'MAPPED_DIRECT',
      'caller-supplied date',
    );
    b.set(
      `${info}/IntermediaryCity`,
      software.intermediaryCity,
      'MAPPED_DIRECT',
      'firm software identity',
    );
    b.set(`${info}/Digest`, '-', 'MAPPED_DIRECT', 'schema allows "-" when no digest is used');
  } else {
    b.gap(
      `${base}/CreationInfo`,
      'NO_SOURCE',
      'software identity',
      'Set TAXSUITE_SW_CREATED_BY once the firm has a software ID',
    );
  }

  b.set(
    `${base}/PartB_TTI`,
    structuredClone(ITR3_ZERO_SKELETON['PartB_TTI']),
    'MAPPED_DERIVED',
    'schema-required amounts default to zero',
  );

  // ---- Part A General 1: identity and filing status.
  mapIdentity(b, base, request.identity, {
    personal: `${gen}/PersonalInfo`,
    refund: `${base}/PartB_TTI/Refund/BankAccountDtls`,
    filing: `${gen}/FilingStatus`,
    employerCategory: false,
  });
  if (request.identity?.identity) {
    b.set(
      `${gen}/PersonalInfo/Status`,
      'I',
      'MAPPED_DERIVED',
      'individual assessee (assumption A-033)',
    );
    b.set(
      `${base}/PartB_TTI/Refund/BankAccountDtls/BankDtlsFlag`,
      request.identity.identity.bankAccounts.length > 0 ? 'Y' : 'N',
      'MAPPED_DERIVED',
      'recorded bank accounts',
    );
  }
  const fs = `${gen}/FilingStatus`;
  b.set(`${fs}/IncFrmBusOrProf`, 'Y', 'MAPPED_DERIVED', 'the case has a business item');
  const choice = (path: string, code: string, allowed: string[]): void => {
    const value = fact(input, code);
    if (typeof value === 'string' && allowed.includes(value)) {
      b.set(path, value, 'MAPPED_DIRECT', `confirmed fact ${code}`);
    } else {
      b.gap(path, 'NO_SOURCE', 'facts', `Confirm the fact ${code} (${allowed.join(' or ')})`);
    }
  };
  choice(`${fs}/ResidentialStatus`, 'RESIDENTIAL_STATUS', ['RES', 'NRI', 'NOR']);
  choice(`${fs}/SeventhProvisio139`, 'SEVENTH_PROVISO_139', ['Y', 'N']);
  choice(`${fs}/HeldUnlistedEqShrPrYrFlg`, 'HELD_UNLISTED_EQ_SHARES', ['Y', 'N']);
  choice(`${fs}/FiiFpiFlag`, 'FII_FPI', ['Y', 'N']);
  choice(`${fs}/ForeignExchangeFlag`, 'FOREIGN_EXCHANGE_TRANSACTIONS', ['Y', 'N']);
  choice(`${base}/PartB_TTI/AssetOutIndiaFlag`, 'FOREIGN_ASSETS', ['YES', 'NO']);
  if (computation.selectedRegimeCode === 'OLD' || computation.selectedRegimeCode === 'NEW') {
    b.set(
      `${fs}/OptOldRegimeCurrAY`,
      computation.selectedRegimeCode === 'OLD' ? 'Y' : 'N',
      'MAPPED_DERIVED',
      'selectedRegimeCode',
    );
  } else {
    b.gap(`${fs}/OptOldRegimeCurrAY`, 'SOURCE_NOT_ASSERTED', 'selectedRegimeCode');
  }
  const dueDate = fact(input, 'ITR_DUE_DATE');
  const filingDate = fact(input, 'ITR_FILING_DATE');
  const isDate = (value: unknown): value is string =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (typeof dueDate === 'string' && AUDIT_DUE_DATES.includes(dueDate)) {
    b.set(`${fs}/ItrFilingDueDate`, dueDate, 'MAPPED_DIRECT', 'confirmed fact ITR_DUE_DATE');
  } else {
    b.gap(
      `${fs}/ItrFilingDueDate`,
      'NO_SOURCE',
      'facts',
      `Confirm ITR_DUE_DATE as one of ${AUDIT_DUE_DATES.join(', ')}`,
    );
  }
  if (input.case?.purpose === 'REVISED') {
    b.set(`${fs}/ReturnFileSec`, 17, 'MAPPED_DERIVED', 'case purpose REVISED (139(5))');
  } else if (input.case?.purpose === 'ORIGINAL' && isDate(dueDate) && isDate(filingDate)) {
    b.set(
      `${fs}/ReturnFileSec`,
      filingDate <= dueDate ? 11 : 12,
      'MAPPED_DERIVED',
      'ITR_FILING_DATE against ITR_DUE_DATE',
    );
  } else {
    b.gap(
      `${fs}/ReturnFileSec`,
      'NO_SOURCE',
      'case purpose and filing facts',
      'Needs an ORIGINAL or REVISED case with confirmed due and filing dates',
    );
  }

  // ---- Part A General 2: audit answers and the nature of business.
  const audit = `${base}/PartA_GEN2/AuditInfo`;
  choice(`${audit}/LiableSec44AAflg`, 'AUDIT_LIABLE_44AA', ['Y', 'N']);
  choice(`${audit}/IncDclrdUs`, 'AUDIT_PRESUMPTIVE_DECLARED', ['Y', 'N']);
  choice(`${audit}/LiableSec44ABflg`, 'AUDIT_LIABLE_44AB', ['Y', 'N']);
  choice(`${audit}/LiableSec92Eflg`, 'AUDIT_LIABLE_92E', ['Y', 'N']);
  choice(`${audit}/AccountAuditFlag`, 'AUDIT_ACCOUNTS_AUDITED_UNDER_OTHER_LAW', ['Y', 'N']);
  if (fact(input, 'AUDIT_LIABLE_44AB') === 'Y') {
    b.gap(
      `${audit}/AuditReportFurnishDate`,
      'NO_SOURCE',
      'tax audit',
      'The audit report details (date, acknowledgement number, auditor) are not captured; they are needed when s.44AB applies',
    );
  }
  const businessItems = input.incomeItems.filter(
    (item) => item.headCode === 'BUSINESS_PROFESSION' && item.details['scheme'] === 'BOOKS',
  );
  const natureCode = String(businessItems[0]?.details['natureOfBusiness'] ?? '');
  if (/^\d{5}$/.test(natureCode)) {
    b.set(
      `${base}/PartA_GEN2/NatOfBus/NatureOfBusiness`,
      [{ Code: natureCode }],
      'MAPPED_DIRECT',
      'business item natureOfBusiness',
    );
  } else {
    b.gap(
      `${base}/PartA_GEN2/NatOfBus`,
      'NO_SOURCE',
      'business item',
      'Needs the five-digit nature of business code',
    );
  }

  if (!detail) {
    b.gap(
      `${base}/PartB-TI`,
      'SOURCE_NOT_ASSERTED',
      'selectedRegimeDetail',
      'This run predates selectedRegimeDetail; re-run the computation',
    );
    return result(b, request);
  }

  // ---- The statements and the business schedules.
  const wholeRupees = (value: string | undefined): number =>
    parseMoney(value ?? '0')
      .toDecimalPlaces(0, 4)
      .toNumber();
  const capital = mapCapitalGains(
    b,
    base,
    input,
    computation,
    ITR3_ZERO_SKELETON['ScheduleCGFor23'],
  );
  const built = statementsFromInput(input);
  let businessIncome = 0;
  let losses: LossMappingResult | undefined;
  if (!built) {
    b.gap(
      `${base}/PARTA_BS`,
      'NO_SOURCE',
      'confirmed trial balance',
      'ITR-3 needs a confirmed trial balance to write the balance sheet and profit and loss account',
    );
  } else {
    const statements = mapStatements(b, base, built.statements);
    const credited = built.statements.profitAndLoss.otherIncome;
    // Whole rupees, half-up, rounded as a Decimal so no float ever carries the figure.
    const otherCredited = credited.rent
      .plus(credited.dividend)
      .plus(credited.interest)
      .plus(credited.fixedAssetProfit)
      .toDecimalPlaces(0, 4)
      .toNumber();
    const business = mapBusiness(b, base, {
      input,
      computation,
      statements,
      otherIncomeCreditedToPl: otherCredited,
    });
    const settlement = computation.selectedRegimeDetail?.businessBooks?.settlement;
    if (!business.withheld && settlement) {
      losses = mapBusinessLosses(b, base, {
        input,
        settlement,
        bpIncome: business.incomeChargeable,
        heads: {
          salary: wholeRupees(computation.incomeByHead['SALARY']),
          otherSources: wholeRupees(computation.incomeByHead['OTHER_SOURCES']),
          houseProperty: detail.houseProperty,
        },
        capital,
      });
      // A loss is carried in the loss schedules; Part B-TI and the CYLA income column take a profit only.
      businessIncome = Math.max(business.incomeChargeable, 0);
    }
    if (built.missingStockFacts.length > 0) {
      b.gap(
        `${base}/TradingAccount`,
        'NO_SOURCE',
        'facts',
        `Confirm the stock facts: ${built.missingStockFacts.join(', ')}`,
      );
    }
  }

  // ---- The other heads: Schedules S, HP and OS, and the rows that carry them through the loss schedules.
  const heads = computation.incomeByHead;
  const salary = parseMoney(heads['SALARY'] ?? '0');
  // House property before any set-off: the loss schedules apply the brought-forward and
  // current-year losses to it, so Part B-TI must start from this figure.
  const houseProperty = parseMoney(detail.houseProperty.incomeBeforeSetOff);
  const otherSources = parseMoney(heads['OTHER_SOURCES'] ?? '0');
  const capitalGains = parseMoney(heads['CAPITAL_GAINS'] ?? '0');
  const hpDetail = detail.houseProperty;
  if (input.incomeItems.some((item) => item.headCode === 'SALARY')) {
    mapSalarySchedule(b, base, {
      input,
      detail,
      salaryIncome: salary,
      identity: request.identity,
    });
  }
  if (heads['HOUSE_PROPERTY'] !== undefined || hpDetail.properties.length > 0) {
    mapHouseProperty(b, `${base}/ScheduleHP`, input, hpDetail, { itr1Limits: false });
  }
  if (input.incomeItems.some((item) => item.headCode === 'OTHER_SOURCES')) {
    mapOtherSourcesSchedule(b, base, {
      input,
      otherIncome: otherSources,
      skeleton: ITR3_ZERO_SKELETON['ScheduleOS'],
    });
  }
  if (
    !capital.mapped &&
    (heads['CAPITAL_GAINS'] !== undefined || input.capitalTransactions.length > 0)
  ) {
    b.gap(
      `${base}/ScheduleCG`,
      'NO_SOURCE',
      'income head CAPITAL_GAINS',
      'Capital gains are carried in Part B-TI but Schedule CG and the special-rate schedules are not built for ITR-3; do not file from this draft',
    );
  }
  const hpLossPresent =
    houseProperty.isNegative() ||
    (hpDetail.broughtForward?.length ?? 0) > 0 ||
    !parseMoney(hpDetail.lossCarriedForward).isZero();
  if (hpLossPresent && !losses) {
    b.gap(
      `${base}/ScheduleCYLA`,
      'NO_SOURCE',
      'house property loss',
      'A house property loss or a brought-forward house property loss needs its set-off against the other heads, which is not built for ITR-3 yet; do not file from this draft',
    );
  }
  const rupees = (value: ReturnType<typeof parseMoney>): number =>
    value.toDecimalPlaces(0, 4).toNumber();
  const salaryRupees = rupees(salary);
  const hpRupees = rupees(houseProperty.isNegative() ? parseMoney('0') : houseProperty);
  const osRupees = rupees(otherSources);

  // Loss schedules: written by mapBusinessLosses when the business was mapped; otherwise zero.
  if (!losses) {
    b.set(
      `${base}/ScheduleCYLA`,
      structuredClone(ITR3_ZERO_SKELETON['ScheduleCYLA']),
      'MAPPED_DERIVED',
      'schema-required amounts default to zero',
    );
    b.set(
      `${base}/ScheduleBFLA`,
      structuredClone(ITR3_ZERO_SKELETON['ScheduleBFLA']),
      'MAPPED_DERIVED',
      'schema-required amounts default to zero',
    );
    b.set(
      `${base}/ScheduleCFL`,
      structuredClone(ITR3_ZERO_SKELETON['ScheduleCFL']),
      'MAPPED_DERIVED',
      'no loss is carried forward',
    );
  }
  // The other heads pass through the set-off schedules unchanged; a loss between heads is the gap above.
  const carry = (
    cylaRow: string,
    bflaRow: string,
    amount: number,
    cylaExtra: Record<string, number>,
    bflaExtra: Record<string, number>,
  ): void => {
    b.set(
      `${base}/ScheduleCYLA/${cylaRow}/IncCYLA`,
      {
        IncOfCurYrUnderThatHead: amount,
        ...cylaExtra,
        IncOfCurYrAfterSetOff: amount,
      },
      'MAPPED_DERIVED',
      'income of the head, no loss set off against it',
    );
    b.set(
      `${base}/ScheduleBFLA/${bflaRow}/IncBFLA`,
      {
        IncOfCurYrUndHeadFromCYLA: amount,
        ...bflaExtra,
        IncOfCurYrAfterSetOffBFLosses: amount,
      },
      'MAPPED_DERIVED',
      'income of the head, no brought-forward loss set off against it',
    );
  };
  if (!losses) {
    if (heads['SALARY'] !== undefined) {
      carry(
        'Salary',
        'Salary',
        salaryRupees,
        { HPlossCurYrSetoff: 0, OthSrcLossNoRaceHorseSetoff: 0 },
        {},
      );
    }
    if (heads['HOUSE_PROPERTY'] !== undefined) {
      carry(
        'HP',
        'HP',
        hpRupees,
        { BusLossSetoff: 0, OthSrcLossNoRaceHorseSetoff: 0 },
        { BFlossPrevYrUndSameHeadSetoff: 0, BFUnabsorbedDeprSetoff: 0, BFAllUs35Cl4Setoff: 0 },
      );
    }
    if (heads['OTHER_SOURCES'] !== undefined) {
      carry(
        'OthSrcExclRaceHorse',
        'OthSrcExclRaceHorse',
        osRupees,
        { HPlossCurYrSetoff: 0, BusLossSetoff: 0 },
        { BFUnabsorbedDeprSetoff: 0, BFAllUs35Cl4Setoff: 0 },
      );
    }
    b.override(
      `${base}/ScheduleBFLA/IncomeOfCurrYrAftCYLABFLA`,
      salaryRupees + hpRupees + osRupees,
      'sum of the heads after set-off',
    );
  }

  // ---- Part B - TI.
  const ti = `${base}/PartB-TI`;
  b.set(
    ti,
    structuredClone(ITR3_ZERO_SKELETON['PartB-TI']),
    'MAPPED_DERIVED',
    'schema-required amounts default to zero',
  );
  b.amount(`${ti}/Salaries`, s(salary), 'incomeByHead.SALARY', true);
  b.amount(
    `${ti}/IncomeFromHP`,
    s(houseProperty.isNegative() ? parseMoney('0') : houseProperty),
    'house property',
    true,
  );
  b.set(
    `${ti}/ProfBusGain/ProfGainNoSpecBus`,
    businessIncome,
    'MAPPED_DERIVED',
    'Schedule BP income chargeable',
  );
  b.set(
    `${ti}/ProfBusGain/TotProfBusGain`,
    businessIncome,
    'MAPPED_DERIVED',
    'Schedule BP income chargeable',
  );
  b.amount(
    `${ti}/IncFromOS/OtherSrcThanOwnRaceHorse`,
    s(otherSources),
    'incomeByHead.OTHER_SOURCES',
    true,
  );
  b.amount(`${ti}/IncFromOS/TotIncFromOS`, s(otherSources), 'incomeByHead.OTHER_SOURCES', true);
  const gainsTotal = capital.mapped
    ? capital.stcg20.plus(capital.stcgApp).plus(capital.ltcg125).plus(capital.vda)
    : capitalGains;
  if (capital.mapped) {
    const gains = `${ti}/CapGain`;
    const rupee = (value: ReturnType<typeof parseMoney>): number =>
      value.toDecimalPlaces(0, 4).toNumber();
    const shortTotal = capital.stcg20.plus(capital.stcgApp);
    b.set(
      `${gains}/ShortTerm/ShortTerm20Per`,
      rupee(capital.stcg20),
      'MAPPED_DERIVED',
      'capital gains',
    );
    b.set(`${gains}/ShortTerm/ShortTerm30Per`, 0, 'MAPPED_DERIVED', 'capital gains');
    b.set(
      `${gains}/ShortTerm/ShortTermAppRate`,
      rupee(capital.stcgApp),
      'MAPPED_DERIVED',
      'capital gains',
    );
    b.set(`${gains}/ShortTerm/ShortTermSplRateDTAA`, 0, 'MAPPED_DERIVED', 'capital gains');
    b.set(
      `${gains}/ShortTerm/TotalShortTerm`,
      rupee(shortTotal),
      'MAPPED_DERIVED',
      'capital gains',
    );
    b.set(
      `${gains}/LongTerm/LongTerm12_5Per`,
      rupee(capital.ltcg125),
      'MAPPED_DERIVED',
      'capital gains',
    );
    b.set(`${gains}/LongTerm/LongTermSplRateDTAA`, 0, 'MAPPED_DERIVED', 'capital gains');
    b.set(
      `${gains}/LongTerm/TotalLongTerm`,
      rupee(capital.ltcg125),
      'MAPPED_DERIVED',
      'capital gains',
    );
    b.set(
      `${gains}/ShortTermLongTermTotal`,
      rupee(shortTotal.plus(capital.ltcg125)),
      'MAPPED_DERIVED',
      'capital gains',
    );
    b.set(
      `${gains}/CapGains30Per115BBH`,
      rupee(capital.vda),
      'MAPPED_DERIVED',
      'virtual digital assets',
    );
    b.set(
      `${ti}/IncChargeTaxSplRate111A112`,
      rupee(capital.stcg20.plus(capital.ltcg125).plus(capital.vda)),
      'MAPPED_DERIVED',
      'capital gains at special rates',
    );
  }
  b.amount(`${ti}/CapGain/TotalCapGains`, s(gainsTotal), 'capital gains', true);
  const headsTotal = parseMoney(String(businessIncome))
    .plus(salary)
    .plus(houseProperty.isNegative() ? parseMoney('0') : houseProperty)
    .plus(otherSources)
    .plus(gainsTotal);
  b.amount(`${ti}/TotalTI`, s(headsTotal), 'sum of the heads', true);
  const currentYearSetOff = losses?.currentYearLossSetOff ?? 0;
  b.set(
    `${ti}/CurrentYearLoss`,
    currentYearSetOff,
    'MAPPED_DERIVED',
    'Schedule CYLA, total losses set off against the heads',
  );
  b.amount(
    `${ti}/BalanceAfterSetoffLosses`,
    s(headsTotal.minus(currentYearSetOff)),
    'total of the heads less the current-year losses set off',
    true,
  );
  const broughtForwardSetOff = losses
    ? losses.broughtForwardLossSetOff +
      losses.broughtForwardDepreciationSetOff +
      losses.houseBroughtForwardSetOff +
      losses.capitalBroughtForwardSetOff
    : 0;
  b.set(
    `${ti}/BroughtFwdLossesSetoff`,
    broughtForwardSetOff,
    'MAPPED_DERIVED',
    'Schedule BFLA total of brought-forward losses and depreciation set off',
  );
  b.amount(
    `${ti}/GrossTotalIncome`,
    s(headsTotal.minus(currentYearSetOff).minus(broughtForwardSetOff)),
    'balance after current-year loss set-off, less brought-forward set-off',
    true,
  );
  b.set(
    `${ti}/LossesOfCurrentYearCarriedFwd`,
    (losses?.currentYearLossCarried ?? 0) +
      (losses?.houseLossCarried ?? 0) +
      (losses?.capitalLossCarried ?? 0),
    'MAPPED_DERIVED',
    "Schedule CFL, the year's losses carried forward",
  );
  // Schedule VIA: the deductions the engine allowed, by section, and the totals Part B-TI repeats.
  const via = mapScheduleVia(b, `${base}/ScheduleVIA`, detail, computation.deductionsAllowed);
  b.set(
    `${ti}/DeductionsUndSchVIADtl/PartBchapterVIA`,
    via.partBAndCaD,
    'MAPPED_DERIVED',
    'Schedule VIA, Part B plus Parts CA and D',
  );
  b.set(
    `${ti}/DeductionsUndSchVIADtl/PartCchapterVIA`,
    via.partC,
    'MAPPED_DERIVED',
    'Schedule VIA, Part C',
  );
  b.set(
    `${ti}/DeductionsUndSchVIADtl/TotDeductUndSchVIA`,
    via.partBAndCaD + via.partC,
    'MAPPED_DERIVED',
    'Schedule VIA total',
  );
  if (via.partBAndCaD + via.partC > 0) {
    b.gap(
      `${base}/Schedule80C`,
      'NO_SOURCE',
      'Chapter VI-A deductions',
      'The sub-schedules behind a Chapter VI-A claim (80C, 80D, 80G and the others) are not built for ITR-3; the portal checks the claim against them',
    );
  }
  b.amount(`${ti}/TotalIncome`, computation.totalIncome, 'totalIncome');
  b.amount(
    `${ti}/AggregateIncome`,
    computation.totalIncome,
    'totalIncome (no agricultural income)',
    true,
  );

  // ---- Part B - TTI.
  const tti = `${base}/PartB_TTI`;
  const comp = `${tti}/ComputationOfTaxLiability`;
  const onTi = `${comp}/TaxPayableOnTI`;
  const normal = parseMoney(computation.normalRateTax).plus(parseMoney(computation.specialRateTax));
  b.amount(`${onTi}/TaxAtNormalRatesOnAggrInc`, computation.normalRateTax, 'normalRateTax');
  b.amount(`${onTi}/TaxAtSpecialRates`, computation.specialRateTax, 'specialRateTax');
  b.amount(`${onTi}/TaxPayableOnTotInc`, s(normal), 'normalRateTax + specialRateTax', true);
  b.amount(`${onTi}/Rebate87A`, computation.rebate, 'rebate');
  const afterRebate = normal.minus(parseMoney(computation.rebate));
  b.amount(
    `${onTi}/TaxPayableOnRebate`,
    s(afterRebate.isNegative() ? parseMoney('0') : afterRebate),
    'tax less rebate',
    true,
  );
  b.amount(`${onTi}/TotalSurcharge`, computation.surcharge, 'surcharge');
  b.amount(`${onTi}/EducationCess`, computation.cess, 'cess');
  if (computation.interest.status === 'COMPUTED' && computation.grossTaxLiability !== undefined) {
    for (const [provision, field] of [
      ['234A', 'IntrstPayUs234A'],
      ['234B', 'IntrstPayUs234B'],
      ['234C', 'IntrstPayUs234C'],
    ] as const) {
      const component = computation.interest.components.find((item) =>
        item.legalProvision?.includes(provision),
      );
      b.amount(
        `${comp}/IntrstPay/${field}`,
        component?.amount,
        `interest component citing ${provision}`,
      );
    }
    // The engine computes the s.234F fee from the released instruction; use it when present.
    const feeComponent = computation.interest.components.find((item) =>
      item.legalProvision?.includes('234F'),
    );
    if (feeComponent?.amount !== undefined) {
      b.amount(
        `${comp}/IntrstPay/LateFilingFee234F`,
        feeComponent.amount,
        'interest component citing 234F',
      );
    } else if (isDate(dueDate) && isDate(filingDate) && filingDate <= dueDate) {
      b.set(
        `${comp}/IntrstPay/LateFilingFee234F`,
        0,
        'MAPPED_DERIVED',
        'filed on or before the due date',
      );
    } else {
      b.gap(
        `${comp}/IntrstPay/LateFilingFee234F`,
        'NO_SOURCE',
        'facts',
        'The s.234F fee for a late return is not computed (assumption A-020)',
      );
    }
  } else {
    b.gap(
      `${comp}/IntrstPay`,
      'SOURCE_NOT_ASSERTED',
      'interest',
      'Interest is not computed; a missing interest amount is never written as zero',
    );
  }

  // Taxes paid.
  const paid = `${tti}/TaxPaid/TaxesPaid`;
  const types: Record<string, string> = {
    ADVANCE_TAX: 'AdvanceTax',
    TDS: 'TDS',
    TCS: 'TCS',
    SELF_ASSESSMENT_TAX: 'SelfAssessmentTax',
  };
  const totals = new Map<string, ReturnType<typeof parseMoney>>();
  let unsupported = false;
  for (const credit of input.credits) {
    const field = types[credit.creditType];
    if (!field) {
      unsupported = true;
      continue;
    }
    totals.set(
      field,
      (totals.get(field) ?? parseMoney('0')).plus(parseMoney(credit.amountClaimed)),
    );
  }
  if (unsupported || computation.taxCreditsAllowed === undefined) {
    b.gap(
      paid,
      'SOURCE_NOT_ASSERTED',
      'credits',
      'A credit has no ITR-3 head or the engine did not assert credits allowed',
    );
  } else {
    let total = parseMoney('0');
    for (const field of Object.values(types)) {
      const amount = totals.get(field) ?? parseMoney('0');
      total = total.plus(amount);
      b.amount(`${paid}/${field}`, s(amount), `sum of ${field} credits claimed`, true);
    }
    if (s(total) === computation.taxCreditsAllowed) {
      b.amount(`${paid}/TotalTaxesPaid`, computation.taxCreditsAllowed, 'taxCreditsAllowed');
    } else {
      b.gap(
        `${paid}/TotalTaxesPaid`,
        'SOURCE_NOT_ASSERTED',
        'credits',
        'Claimed credits differ from allowed credits',
      );
    }
  }
  mapTaxesPaidSchedules(b, base, input);

  // The tax chain from the rounded figures, so every identity holds (assumption A-021).
  const numberAt = (path: string): number | undefined => {
    const value = path
      .split('/')
      .filter(Boolean)
      .reduce<unknown>(
        (node, key) => (node as Record<string, unknown> | undefined)?.[key],
        b.payload,
      );
    return typeof value === 'number' ? value : undefined;
  };
  const afterRebateN = numberAt(`${onTi}/TaxPayableOnRebate`);
  const surchargeN = numberAt(`${onTi}/TotalSurcharge`);
  const cessN = numberAt(`${onTi}/EducationCess`);
  const interestParts = [
    'IntrstPayUs234A',
    'IntrstPayUs234B',
    'IntrstPayUs234C',
    'LateFilingFee234F',
  ].map((key) => numberAt(`${comp}/IntrstPay/${key}`));
  if (afterRebateN !== undefined && surchargeN !== undefined && cessN !== undefined) {
    const interestLines = interestParts.every((value) => value !== undefined)
      ? (interestParts as number[]).map(toDecimal)
      : undefined;
    const totalPaid = numberAt(`${paid}/TotalTaxesPaid`);
    const chain = portalTaxChain({
      taxAfterRebate: toDecimal(afterRebateN),
      surcharge: toDecimal(surchargeN),
      cess: toDecimal(cessN),
      interestLines: interestLines ?? [],
      totalPaid: totalPaid === undefined ? undefined : toDecimal(totalPaid),
    });
    const gross = toNumber(chain.grossTaxLiability);
    b.set(
      `${onTi}/GrossTaxLiability`,
      gross,
      'MAPPED_DERIVED',
      'tax after rebate + surcharge + cess',
    );
    b.set(
      `${comp}/GrossTaxPayable`,
      gross,
      'MAPPED_DERIVED',
      'same as GrossTaxLiability (no deferred tax)',
    );
    b.set(
      `${comp}/TaxPayAfterCreditUs115JD`,
      gross,
      'MAPPED_DERIVED',
      'no alternate minimum tax credit',
    );
    b.set(
      `${comp}/TaxRelief/TotTaxRelief`,
      0,
      'MAPPED_DERIVED',
      'sections 89, 90 and 91 relief is not modelled',
    );
    b.set(
      `${comp}/NetTaxLiability`,
      toNumber(chain.netTaxLiability),
      'MAPPED_DERIVED',
      'no relief under sections 89, 90, 91',
    );
    if (interestLines !== undefined) {
      b.set(
        `${comp}/IntrstPay/TotalIntrstPay`,
        toNumber(chain.totalInterest),
        'MAPPED_DERIVED',
        'sum of 234A, 234B, 234C and 234F',
      );
      b.set(
        `${comp}/AggregateTaxInterestLiability`,
        toNumber(chain.totalTaxAndInterest),
        'MAPPED_DERIVED',
        'net tax + interest and fee',
      );
      if (chain.balancePayable !== undefined && chain.refundDue !== undefined) {
        b.set(
          `${tti}/TaxPaid/BalTaxPayable`,
          toNumber(chain.balancePayable),
          'MAPPED_DERIVED',
          'aggregate liability - taxes paid',
        );
        b.set(
          `${tti}/Refund/RefundDue`,
          toNumber(chain.refundDue),
          'MAPPED_DERIVED',
          'taxes paid - aggregate liability',
        );
      }
    }
  }

  // ---- Verification.
  const who = request.identity?.identity;
  if (request.identity?.pan && who) {
    const name = [who.firstName, who.middleName, who.surnameOrOrgName].filter(Boolean).join(' ');
    const declaration = `${base}/Verification/Declaration`;
    b.set(
      `${declaration}/AssesseeVerName`,
      name || (request.identity.legalName ?? ''),
      'MAPPED_DERIVED',
      'taxpayer identity',
    );
    b.set(`${declaration}/FatherName`, who.fatherName, 'MAPPED_DERIVED', 'taxpayer identity');
    b.set(`${declaration}/AssesseeVerPAN`, request.identity.pan, 'MAPPED_DERIVED', 'client record');
    b.set(
      `${base}/Verification/Capacity`,
      request.identity.representativeAssessee ? 'R' : 'S',
      'MAPPED_DERIVED',
      'representativeAssessee',
    );
    b.gap(
      `${base}/Verification/Date`,
      'NO_SOURCE',
      'verification',
      'The date of verification is entered when the return is signed',
    );
    b.set(
      `${base}/Verification/Place`,
      who.address.cityOrTownOrDistrict,
      'MAPPED_DERIVED',
      'residence city (assumption A-020)',
    );
  } else {
    b.gap(`${base}/Verification`, 'NO_SOURCE', 'verification', 'Needs the taxpayer identity');
  }
  return result(b, request);
}

function result(b: DraftBuilder, request: ItrDraftInput): ItrDraftResult {
  return {
    adapterVersion: ITR3_AY2026_27_ADAPTER_VERSION,
    formCode: 'ITR-3',
    assessmentYear: '2026-27',
    payload: b.payload,
    mapping: b.mapping,
    engineeringOnly:
      request.engineeringRelease || request.computation.computationMode === 'PREVIEW',
  };
}
