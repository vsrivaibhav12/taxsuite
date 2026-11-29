import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { formatDecimal, parseMoney, portalTaxChain } from '@taxsuite/tax-engine';
import {
  DraftBuilder,
  ITR1_AY2026_27_ADAPTER_VERSION,
  mapHouseProperty,
  mapIdentity,
  pinCodeNumber,
  text,
  type ItrDraftInput,
  type ItrDraftResult,
} from './itr1-ay2026-27';
import { toDecimal, toNumber } from './rupee';
import { mapCapitalGains } from './itr2-capital-gains';
import { ITR2_ZERO_SKELETON } from './itr2-skeleton.generated';

/**
 * ITR-2 (AY 2026-27) draft mapper for resident individuals with salary, house property (any
 * number of properties, with loss carry-forward and brought-forward loss) and other sources.
 *
 * Capital gains, foreign assets and income from business are not modelled; the schema's required
 * numeric fields for those schedules are written as 0 from a skeleton generated out of the pinned
 * schema (scripts/gen-itr2-skeleton.mjs). Anything the case cannot source (residential status and
 * the other questionnaire answers, employer address, the filing date of an earlier year's loss)
 * is a reported gap, never an invented value. See assumptions A-037 to A-040.
 */
export const ITR2_AY2026_27_ADAPTER_VERSION = ITR1_AY2026_27_ADAPTER_VERSION;

const NATURE_OF_EMPLOYMENT = new Set(['CGOV', 'SGOV', 'PSU', 'PE', 'PESG', 'PEPS', 'PEO', 'OTH']);

function fact(input: TaxCaseInput, code: string): unknown {
  return input.facts.find((item) => item.factCode === code && item.status === 'CONFIRMED')?.value;
}

function num(value: string | undefined): number {
  return parseMoney(value ?? '0')
    .toDecimalPlaces(0, 4)
    .toNumber();
}

/** Assessment year in which a loss of the given income year is carried forward from. */
function yearsBefore(originPeriodCode: string, currentStart: number): number | undefined {
  const match = /^FY(\d{4})-\d{2}$/.exec(originPeriodCode);
  return match ? currentStart - Number(match[1]) : undefined;
}

const CFL_KEYS = [
  undefined,
  'LossCFFromPrevYrToAY',
  'LossCFFromPrev2ndYearFromAY',
  'LossCFFromPrev3rdYearFromAY',
  'LossCFFromPrev4thYearFromAY',
  'LossCFFromPrev5thYearFromAY',
  'LossCFFromPrev6thYearFromAY',
  'LossCFFromPrev7thYearFromAY',
  'LossCFFromPrev8thYearFromAY',
] as const;

export function buildItr2Ay2026_27Draft(request: ItrDraftInput): ItrDraftResult {
  const { input, computation } = request;
  const b = new DraftBuilder(request.wholeRupeeRounding === true);
  const base = '/ITR/ITR2';
  const gen = `${base}/PartA_GEN1`;
  const detail = computation.selectedRegimeDetail;
  const finalStatutory = !request.engineeringRelease && computation.computationMode === 'FINAL';

  b.set(`${base}/Form_ITR2/FormName`, 'ITR-2', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR2/Description`, 'FORM ITR-2', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR2/AssessmentYear`, '2026', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR2/SchemaVer`, 'Ver1.0', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR2/FormVer`, 'Ver1.0', 'MAPPED_DIRECT', 'schema constant');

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

  // Filing status and the questionnaire answers, each from a confirmed fact.
  const fs = `${gen}/FilingStatus`;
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
  choice(`${base}/PartB_TTI/AssetOutIndiaFlag`, 'FOREIGN_ASSETS', ['YES', 'NO']);
  if (computation.selectedRegimeCode === 'OLD' || computation.selectedRegimeCode === 'NEW') {
    b.set(
      `${fs}/OptOutNewTaxRegime`,
      computation.selectedRegimeCode === 'OLD' ? 'Y' : 'N',
      'MAPPED_DERIVED',
      'selectedRegimeCode',
    );
  } else {
    b.gap(`${fs}/OptOutNewTaxRegime`, 'SOURCE_NOT_ASSERTED', 'selectedRegimeCode');
  }
  const dueDate = fact(input, 'ITR_DUE_DATE');
  const filingDate = fact(input, 'ITR_FILING_DATE');
  const isDate = (value: unknown): value is string =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (isDate(dueDate))
    b.set(`${fs}/ItrFilingDueDate`, dueDate, 'MAPPED_DIRECT', 'confirmed fact ITR_DUE_DATE');
  else b.gap(`${fs}/ItrFilingDueDate`, 'NO_SOURCE', 'facts', 'No confirmed ITR_DUE_DATE fact');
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

  if (!detail) {
    b.gap(
      `${base}/PartB-TI`,
      'SOURCE_NOT_ASSERTED',
      'selectedRegimeDetail',
      'This run predates selectedRegimeDetail; re-run the computation',
    );
    return result(b, request, computation);
  }
  if (computation.incomeByHead['BUSINESS_PROFESSION'] !== undefined) {
    b.gap(
      base,
      'NO_SOURCE',
      'income head BUSINESS_PROFESSION',
      'Business income cannot be reported in ITR-2; this return needs ITR-4',
    );
  }

  // Heads and the loss set-off between them.
  const hp = detail.houseProperty;
  const salaryIncome = parseMoney(computation.incomeByHead['SALARY'] ?? '0');
  const otherIncome = parseMoney(computation.incomeByHead['OTHER_SOURCES'] ?? '0');
  const hpBefore = parseMoney(hp.incomeBeforeSetOff);
  const hpPositive = hpBefore.isNegative() ? parseMoney('0') : hpBefore;
  const hpLoss = hpBefore.isNegative() ? hpBefore.negated() : parseMoney('0');
  const setOff = parseMoney(hp.lossSetOffAgainstOtherHeads);
  const bfSetOff = parseMoney(hp.broughtForwardSetOff);
  // The loss goes against salary first and then other sources (assumption A-039).
  const againstSalary = setOff.lessThan(salaryIncome) ? setOff : salaryIncome;
  const afterSalaryRoom = setOff.minus(againstSalary);
  const againstOther = afterSalaryRoom.lessThan(otherIncome) ? afterSalaryRoom : otherIncome;
  const salaryAfter = salaryIncome.minus(againstSalary);
  const otherAfter = otherIncome.minus(againstOther);
  const hpAfterBf = hpPositive.minus(bfSetOff);
  const currentCarry = hpLoss.minus(setOff);
  const s = (d: ReturnType<typeof parseMoney>): string => formatDecimal(d);

  // Schedule S.
  const salaryItems = input.incomeItems.filter((item) => item.headCode === 'SALARY');
  if (salaryItems.length > 0) {
    const sch = `${base}/ScheduleS`;
    const category = request.identity?.identity?.employerCategory;
    salaryItems.forEach((item, index) => {
      const row = `${sch}/Salaries/${index}`;
      const details = (item.details ?? {}) as Record<string, unknown>;
      b.set(`${row}/NameOfEmployer`, item.sourceName, 'MAPPED_DIRECT', 'salary item');
      if (category && NATURE_OF_EMPLOYMENT.has(category)) {
        b.set(
          `${row}/NatureOfEmployment`,
          category,
          'MAPPED_DIRECT',
          'taxpayer identity employer category',
        );
      } else {
        b.gap(
          `${row}/NatureOfEmployment`,
          'NO_SOURCE',
          'taxpayer identity',
          'Record the employer category',
        );
      }
      const tan = text(details['employerTan']);
      if (tan)
        b.set(`${row}/TANofEmployer`, tan, 'MAPPED_DIRECT', 'salary item details.employerTan');
      const address = (details['employerAddress'] ?? {}) as Record<string, unknown>;
      const addr = text(address['addrDetail']);
      const city = text(address['cityOrTownOrDistrict']);
      const state = text(address['stateCode']);
      if (addr && city && state) {
        b.set(
          `${row}/AddressDetail/AddrDetail`,
          addr,
          'MAPPED_DIRECT',
          'salary item details.employerAddress',
        );
        b.set(
          `${row}/AddressDetail/CityOrTownOrDistrict`,
          city,
          'MAPPED_DIRECT',
          'salary item details.employerAddress',
        );
        b.set(
          `${row}/AddressDetail/StateCode`,
          state,
          'MAPPED_DIRECT',
          'salary item details.employerAddress',
        );
        const pin = pinCodeNumber(text(address['pinCode']));
        if (pin !== undefined)
          b.set(
            `${row}/AddressDetail/PinCode`,
            pin,
            'MAPPED_DIRECT',
            'salary item details.employerAddress',
          );
      } else {
        b.gap(
          `${row}/AddressDetail`,
          'NO_SOURCE',
          'salary item details.employerAddress',
          'Record the employer address, city and state code',
        );
      }
      b.amount(`${row}/Salarys/GrossSalary`, item.grossAmount, 'salary item gross amount');
      b.amount(
        `${row}/Salarys/Salary`,
        item.grossAmount,
        'salary item gross amount (all treated as s.17(1) salary, A-020)',
        true,
      );
      for (const key of [
        'ValueOfPerquisites',
        'ProfitsinLieuOfSalary',
        'IncomeNotified89A',
        'IncomeNotifiedOther89A',
      ]) {
        b.set(`${row}/Salarys/${key}`, 0, 'MAPPED_DERIVED', 'not modelled (A-020)');
      }
    });
    const standard = parseMoney(detail.standardDeduction);
    const professional = parseMoney(detail.professionalTax);
    b.amount(`${sch}/TotalGrossSalary`, detail.salaryGross, 'selectedRegimeDetail.salaryGross');
    b.set(
      `${sch}/AllwncExtentExemptUs10`,
      0,
      'MAPPED_DERIVED',
      'section 10 exemptions are record-only',
    );
    b.amount(`${sch}/NetSalary`, detail.salaryGross, 'selectedRegimeDetail.salaryGross', true);
    b.amount(
      `${sch}/DeductionUS16`,
      s(standard.plus(professional)),
      'standard deduction + professional tax',
      true,
    );
    b.amount(
      `${sch}/DeductionUnderSection16ia`,
      s(standard),
      'selectedRegimeDetail.standardDeduction',
    );
    b.set(`${sch}/EntertainmntalwncUs16ii`, 0, 'MAPPED_DERIVED', 'not modelled');
    b.amount(
      `${sch}/ProfessionalTaxUs16iii`,
      s(professional),
      'selectedRegimeDetail.professionalTax',
    );
    b.amount(`${sch}/TotIncUnderHeadSalaries`, s(salaryIncome), 'incomeByHead.SALARY');
  }

  // Schedule HP.
  const hpBase = `${base}/ScheduleHP`;
  mapHouseProperty(b, hpBase, input, hp, { itr1Limits: false });

  // Schedule OS: zero skeleton, then the lines the case has.
  b.set(
    `${base}/ScheduleOS`,
    structuredClone(ITR2_ZERO_SKELETON['ScheduleOS']),
    'MAPPED_DERIVED',
    'schema-required amounts, 0 where the case has no such income',
  );
  const os = `${base}/ScheduleOS`;
  const otherItems = input.incomeItems.filter((item) => item.headCode === 'OTHER_SOURCES');
  const sumOf = (codes: string[]): string =>
    s(
      otherItems
        .filter((item) => codes.includes(item.subheadCode ?? ''))
        .reduce((total, item) => total.plus(parseMoney(item.grossAmount)), parseMoney('0')),
    );
  const savings = sumOf(['SAVINGS_ACCOUNT_INTEREST']);
  const deposits = sumOf(['FIXED_DEPOSIT_INTEREST']);
  const dividend = sumOf(['DIVIDEND']);
  const known = ['SAVINGS_ACCOUNT_INTEREST', 'FIXED_DEPOSIT_INTEREST', 'DIVIDEND'];
  const unclassified = s(
    otherItems
      .filter((item) => !known.includes(item.subheadCode ?? ''))
      .reduce((total, item) => total.plus(parseMoney(item.grossAmount)), parseMoney('0')),
  );
  const interestTotal = s(parseMoney(savings).plus(parseMoney(deposits)));
  const osRow = `${os}/IncOthThanOwnRaceHorse`;
  b.amount(`${osRow}/GrossIncChrgblTaxAtAppRate`, s(otherIncome), 'incomeByHead.OTHER_SOURCES');
  b.amount(`${osRow}/DividendGross`, dividend, 'other-sources items, subhead DIVIDEND');
  b.amount(`${osRow}/DividendOthThan22e`, dividend, 'other-sources items, subhead DIVIDEND');
  b.amount(`${osRow}/InterestGross`, interestTotal, 'savings and deposit interest', true);
  b.amount(
    `${osRow}/IntrstFrmSavingBank`,
    savings,
    'other-sources items, subhead SAVINGS_ACCOUNT_INTEREST',
  );
  b.amount(
    `${osRow}/IntrstFrmTermDeposit`,
    deposits,
    'other-sources items, subhead FIXED_DEPOSIT_INTEREST',
  );
  b.amount(`${osRow}/AnyOtherIncome`, unclassified, 'other-sources items with another subhead');
  if (parseMoney(dividend).greaterThan(parseMoney('0'))) {
    b.gap(
      `${os}/DividendIncUs115BBDA`,
      'NO_SOURCE',
      'other-sources items',
      'Dividend needs its quarterly break-up; the case records only the total',
    );
  }
  if (parseMoney(unclassified).greaterThan(parseMoney('0'))) {
    b.gap(
      `${osRow}/OthersInc`,
      'NO_SOURCE',
      'other-sources items',
      'Other income needs a nature description for each item',
    );
  }
  b.amount(`${os}/TotOthSrcNoRaceHorse`, s(otherIncome), 'incomeByHead.OTHER_SOURCES', true);
  b.amount(`${os}/IncChargeable`, s(otherIncome), 'incomeByHead.OTHER_SOURCES', true);

  // Current-year loss set-off, brought-forward loss set-off, and losses to carry forward.
  b.set(
    `${base}/ScheduleCYLA`,
    structuredClone(ITR2_ZERO_SKELETON['ScheduleCYLA']),
    'MAPPED_DERIVED',
    'schema-required amounts, 0 for heads the case does not have',
  );
  b.set(
    `${base}/ScheduleBFLA`,
    structuredClone(ITR2_ZERO_SKELETON['ScheduleBFLA']),
    'MAPPED_DERIVED',
    'schema-required amounts, 0 for heads the case does not have',
  );
  b.set(
    `${base}/ScheduleCFL`,
    structuredClone(ITR2_ZERO_SKELETON['ScheduleCFL']),
    'MAPPED_DERIVED',
    'schema-required amounts, 0 for heads the case does not have',
  );
  const cy = `${base}/ScheduleCYLA`;
  const bf = `${base}/ScheduleBFLA`;
  // Listed-equity capital gains (A-068). When the case has other capital gains the schedule is
  // withheld with a gap, and the totals below then exclude them.
  const capital = mapCapitalGains(b, base, input, computation);
  const cgNet = capital.stcg20.plus(capital.stcgApp).plus(capital.ltcg125);
  // The house-property loss goes against salary, other sources and slab-rate gains first (the
  // engine's normal income), then the special-rate gains the engine reports per bucket.
  const afterOther = afterSalaryRoom.minus(againstOther);
  const hpOnSlabGains = afterOther.lessThan(capital.stcgApp) ? afterOther : capital.stcgApp;
  const hpOnGains = {
    stcg20: capital.hpSetOff.stcg20,
    stcgApp: capital.hpSetOff.stcgApp.plus(hpOnSlabGains),
    ltcg125: capital.hpSetOff.ltcg125,
  };
  const afterBfAdjusted = {
    stcg20: capital.afterBf.stcg20,
    stcgApp: capital.afterBf.stcgApp.minus(hpOnSlabGains),
    ltcg125: capital.afterBf.ltcg125,
  };
  const cgAfterBf = afterBfAdjusted.stcg20
    .plus(afterBfAdjusted.stcgApp)
    .plus(afterBfAdjusted.ltcg125);
  for (const [head, income, hpCut, after] of [
    ['STCG20Per', capital.stcg20, hpOnGains.stcg20, afterBfAdjusted.stcg20],
    ['STCGAppRate', capital.stcgApp, hpOnGains.stcgApp, afterBfAdjusted.stcgApp],
    ['LTCG12_5Per', capital.ltcg125, hpOnGains.ltcg125, afterBfAdjusted.ltcg125],
  ] as const) {
    if (!capital.mapped || (income.isZero() && after.isZero())) continue;
    const afterCyla = income.minus(hpCut);
    b.amount(`${cy}/${head}/IncCYLA/IncOfCurYrUnderThatHead`, s(income), 'capital gains', true);
    b.amount(
      `${cy}/${head}/IncCYLA/HPlossCurYrSetoff`,
      s(hpCut),
      'house property loss set off against gains',
      true,
    );
    b.amount(`${cy}/${head}/IncCYLA/IncOfCurYrAfterSetOff`, s(afterCyla), 'capital gains', true);
    b.amount(
      `${bf}/${head}/IncBFLA/IncOfCurYrUndHeadFromCYLA`,
      s(afterCyla),
      'capital gains after current-year loss',
      true,
    );
    b.amount(
      `${bf}/${head}/IncBFLA/BFlossPrevYrUndSameHeadSetoff`,
      s(afterCyla.minus(after)),
      'brought-forward capital loss set off',
      true,
    );
    b.amount(
      `${bf}/${head}/IncBFLA/IncOfCurYrAfterSetOffBFLosses`,
      s(after),
      'capital gains after brought-forward losses',
      true,
    );
  }
  b.amount(`${cy}/Salary/IncCYLA/IncOfCurYrUnderThatHead`, s(salaryIncome), 'incomeByHead.SALARY');
  b.amount(
    `${cy}/Salary/IncCYLA/HPlossCurYrSetoff`,
    s(againstSalary),
    'house property loss set off against salary (A-039)',
    true,
  );
  b.amount(
    `${cy}/Salary/IncCYLA/IncOfCurYrAfterSetOff`,
    s(salaryAfter),
    'salary after the loss',
    true,
  );
  b.amount(
    `${cy}/HP/IncCYLA/IncOfCurYrUnderThatHead`,
    s(hpPositive),
    'house property income (a loss is shown below)',
    true,
  );
  b.amount(`${cy}/HP/IncCYLA/IncOfCurYrAfterSetOff`, s(hpPositive), 'house property income', true);
  b.amount(
    `${cy}/OthSrcExclRaceHorse/IncCYLA/IncOfCurYrUnderThatHead`,
    s(otherIncome),
    'incomeByHead.OTHER_SOURCES',
  );
  b.amount(
    `${cy}/OthSrcExclRaceHorse/IncCYLA/HPlossCurYrSetoff`,
    s(againstOther),
    'house property loss set off against other sources (A-039)',
    true,
  );
  b.amount(
    `${cy}/OthSrcExclRaceHorse/IncCYLA/IncOfCurYrAfterSetOff`,
    s(otherAfter),
    'other sources after the loss',
    true,
  );
  b.amount(`${cy}/TotalCurYr/TotHPlossCurYr`, s(hpLoss), 'current-year house property loss', true);
  b.amount(
    `${cy}/TotalLossSetOff/TotHPlossCurYrSetoff`,
    s(setOff),
    'selectedRegimeDetail.houseProperty.lossSetOffAgainstOtherHeads',
  );
  b.amount(
    `${cy}/LossRemAftSetOff/BalHPlossCurYrAftSetoff`,
    s(currentCarry),
    'current-year loss left after set-off',
    true,
  );

  b.amount(
    `${bf}/Salary/IncBFLA/IncOfCurYrUndHeadFromCYLA`,
    s(salaryAfter),
    'salary after CYLA',
    true,
  );
  b.amount(
    `${bf}/Salary/IncBFLA/IncOfCurYrAfterSetOffBFLosses`,
    s(salaryAfter),
    'salary after CYLA',
    true,
  );
  b.amount(
    `${bf}/HP/IncBFLA/IncOfCurYrUndHeadFromCYLA`,
    s(hpPositive),
    'house property income',
    true,
  );
  b.amount(
    `${bf}/HP/IncBFLA/BFlossPrevYrUndSameHeadSetoff`,
    s(bfSetOff),
    'selectedRegimeDetail.houseProperty.broughtForwardSetOff',
  );
  b.amount(
    `${bf}/HP/IncBFLA/IncOfCurYrAfterSetOffBFLosses`,
    s(hpAfterBf),
    'house property income after brought-forward loss',
    true,
  );
  b.amount(
    `${bf}/OthSrcExclRaceHorse/IncBFLA/IncOfCurYrUndHeadFromCYLA`,
    s(otherAfter),
    'other sources after CYLA',
    true,
  );
  b.amount(
    `${bf}/OthSrcExclRaceHorse/IncBFLA/IncOfCurYrAfterSetOffBFLosses`,
    s(otherAfter),
    'other sources after CYLA',
    true,
  );
  b.amount(
    `${bf}/TotalBFLossSetOff/TotBFLossSetoff`,
    s(bfSetOff.plus(capital.bfSetOff)),
    'brought-forward loss set off',
    true,
  );
  b.amount(
    `${bf}/IncomeOfCurrYrAftCYLABFLA`,
    s(salaryAfter.plus(hpAfterBf).plus(otherAfter).plus(cgAfterBf)),
    'sum of the heads after set-off',
    true,
  );

  const cfl = `${base}/ScheduleCFL`;
  const currentStart = Number(/^FY(\d{4})/.exec(input.case.taxPeriod.periodCode)?.[1] ?? '0');
  const byYear = new Map<
    string,
    {
      origin: string;
      hp: ReturnType<typeof parseMoney>;
      st: ReturnType<typeof parseMoney>;
      lt: ReturnType<typeof parseMoney>;
    }
  >();
  const zero = parseMoney('0');
  const addLoss = (
    origin: string,
    kind: 'hp' | 'st' | 'lt',
    amount: ReturnType<typeof parseMoney>,
  ): void => {
    const back = yearsBefore(origin, currentStart);
    const key = back === undefined ? undefined : CFL_KEYS[back];
    if (!key) {
      b.gap(
        `${cfl}/${origin}`,
        'NO_SOURCE',
        'loss balances',
        `A loss from ${origin} cannot be placed in the eight-year schedule`,
      );
      return;
    }
    const row = byYear.get(key) ?? { origin, hp: zero, st: zero, lt: zero };
    row[kind] = row[kind].plus(amount);
    byYear.set(key, row);
  };
  for (const line of hp.broughtForward ?? [])
    addLoss(line.originPeriodCode, 'hp', parseMoney(line.opening));
  for (const line of capital.broughtForward) {
    if (line.lapsed) continue;
    addLoss(line.originPeriodCode, line.type === 'SHORT_TERM' ? 'st' : 'lt', line.opening);
  }
  for (const [key, row] of byYear) {
    const year = `${cfl}/${key}/CarryFwdLossDetail`;
    b.amount(`${year}/TotalSTCGPTILossCF`, s(row.st), `capital loss balance ${row.origin}`, true);
    b.amount(`${year}/TotalLTCGPTILossCF`, s(row.lt), `capital loss balance ${row.origin}`, true);
    b.amount(`${year}/TotalHPPTILossCF`, s(row.hp), `loss balance ${row.origin}`, true);
    const recorded = input.losses.find(
      (loss) => loss.originPeriodCode === row.origin && isDate(loss.priorReturnFilingDate),
    )?.priorReturnFilingDate;
    const filed = recorded ?? fact(input, `LOSS_RETURN_FILING_DATE_${row.origin}`);
    if (isDate(filed)) {
      b.set(`${year}/DateOfFiling`, filed, 'MAPPED_DIRECT', 'confirmed loss filing-date fact');
    } else {
      b.gap(
        `${year}/DateOfFiling`,
        'NO_SOURCE',
        'loss balances',
        `Confirm the fact LOSS_RETURN_FILING_DATE_${row.origin} (the date the return for that year was filed, YYYY-MM-DD)`,
      );
    }
  }
  const summary = (name: string, amounts: [string, string, string], source: string): void => {
    const detailPath = `${cfl}/${name}/LossSummaryDetail`;
    b.amount(`${detailPath}/TotalHPPTILossCF`, amounts[0], source, true);
    b.amount(`${detailPath}/TotalSTCGPTILossCF`, amounts[1], source, true);
    b.amount(`${detailPath}/TotalLTCGPTILossCF`, amounts[2], source, true);
  };
  const openingOf = (type: 'SHORT_TERM' | 'LONG_TERM'): ReturnType<typeof parseMoney> =>
    capital.broughtForward
      .filter((line) => line.type === type && !line.lapsed)
      .reduce((total, line) => total.plus(line.opening), zero);
  const remainingOf = (type: 'SHORT_TERM' | 'LONG_TERM'): ReturnType<typeof parseMoney> =>
    capital.broughtForward
      .filter((line) => line.type === type && !line.lapsed)
      .reduce((total, line) => total.plus(line.remaining), zero);
  summary(
    'TotalOfBFLossesEarlierYrs',
    [
      s((hp.broughtForward ?? []).reduce((t, l) => t.plus(parseMoney(l.opening)), zero)),
      s(openingOf('SHORT_TERM')),
      s(openingOf('LONG_TERM')),
    ],
    'brought-forward balances',
  );
  summary(
    'AdjTotBFLossInBFLA',
    [s(bfSetOff), s(capital.bfUsed.shortTerm), s(capital.bfUsed.longTerm)],
    'brought-forward loss set off',
  );
  summary(
    'CurrentAYloss',
    [s(currentCarry), s(capital.carryForward.shortTerm), s(capital.carryForward.longTerm)],
    'current-year loss to carry forward',
  );
  summary(
    'TotalLossCFSummary',
    [
      hp.lossCarriedForward,
      s(remainingOf('SHORT_TERM').plus(capital.carryForward.shortTerm)),
      s(remainingOf('LONG_TERM').plus(capital.carryForward.longTerm)),
    ],
    'losses carried forward',
  );

  // Schedule VIA.
  const via = `${base}/ScheduleVIA`;
  const sections: Array<[string, string]> = [
    ['80C', 'Section80C'],
    ['80CCD2', 'Section80CCDEmployer'],
    ['80D', 'Section80D'],
    ['80TTA', 'Section80TTA'],
  ];
  const everySection = [
    'Section80C',
    'Section80CCC',
    'Section80CCDEmployeeOrSE',
    'Section80CCD1B',
    'Section80CCDEmployer',
    'Section80D',
    'Section80DD',
    'Section80DDB',
    'Section80E',
    'Section80EE',
    'Section80EEA',
    'Section80EEB',
    'Section80G',
    'Section80GG',
    'Section80GGA',
    'Section80GGC',
    'Section80U',
    'Section80TTA',
    'Section80TTB',
    'AnyOthSec80CCH',
  ];
  const allowedByField = new Map(
    sections.map(([code, field]) => [field, detail.deductionsAllowedByCode[code] ?? '0.00']),
  );
  const claimedByField = new Map(
    sections.map(([code, field]) => [field, detail.deductionsClaimedByCode[code] ?? '0.00']),
  );
  let claimedTotal = parseMoney('0');
  for (const field of everySection) {
    const claimed = claimedByField.get(field) ?? '0.00';
    claimedTotal = claimedTotal.plus(parseMoney(claimed));
    b.amount(
      `${via}/DeductUndChapVIA/${field}`,
      allowedByField.get(field) ?? '0.00',
      `deductionsAllowedByCode (${field})`,
    );
    b.amount(`${via}/UsrDeductUndChapVIA/${field}`, claimed, `deductionsClaimedByCode (${field})`);
  }
  b.amount(
    `${via}/DeductUndChapVIA/TotalChapVIADeductions`,
    computation.deductionsAllowed,
    'deductionsAllowed',
  );
  b.amount(
    `${via}/UsrDeductUndChapVIA/TotalChapVIADeductions`,
    s(claimedTotal),
    'sum of claimed amounts',
    true,
  );

  // Part B - TI.
  b.set(
    `${base}/PartB-TI`,
    structuredClone(ITR2_ZERO_SKELETON['PartB-TI']),
    'MAPPED_DERIVED',
    'schema-required amounts, 0 for capital gains and special-rate income',
  );
  const ti = `${base}/PartB-TI`;
  b.amount(`${ti}/Salaries`, s(salaryIncome), 'incomeByHead.SALARY');
  if (capital.mapped) {
    const gains = `${ti}/CapGain`;
    const shortTotal = capital.stcg20.plus(capital.stcgApp);
    b.amount(`${gains}/ShortTerm/ShortTerm20Per`, s(capital.stcg20), 'capital gains', true);
    b.amount(`${gains}/ShortTerm/ShortTermAppRate`, s(capital.stcgApp), 'capital gains', true);
    b.amount(`${gains}/ShortTerm/TotalShortTerm`, s(shortTotal), 'capital gains', true);
    b.amount(`${gains}/LongTerm/LongTerm12_5Per`, s(capital.ltcg125), 'capital gains', true);
    b.amount(`${gains}/LongTerm/TotalLongTerm`, s(capital.ltcg125), 'capital gains', true);
    b.amount(`${gains}/ShortTermLongTermTotal`, s(cgNet), 'capital gains', true);
    b.amount(`${gains}/CapGains30Per115BBH`, s(capital.vda), 'virtual digital assets', true);
    b.amount(`${gains}/TotalCapGains`, s(cgNet.plus(capital.vda)), 'capital gains', true);
    b.amount(
      `${ti}/IncChargeTaxSplRate111A112`,
      s(capital.stcg20.plus(capital.ltcg125).plus(capital.vda)),
      'capital gains at special rates',
      true,
    );
  }
  b.amount(`${ti}/IncomeFromHP`, s(hpPositive), 'house property income', true);
  b.amount(
    `${ti}/IncFromOS/OtherSrcThanOwnRaceHorse`,
    s(otherIncome),
    'incomeByHead.OTHER_SOURCES',
  );
  b.amount(`${ti}/IncFromOS/TotIncFromOS`, s(otherIncome), 'incomeByHead.OTHER_SOURCES', true);
  b.amount(
    `${ti}/TotalTI`,
    s(salaryIncome.plus(hpPositive).plus(otherIncome).plus(cgNet).plus(capital.vda)),
    'sum of the heads',
    true,
  );
  b.amount(`${ti}/CurrentYearLoss`, s(setOff), 'current-year loss set off', true);
  b.amount(
    `${ti}/BalanceAfterSetoffLosses`,
    s(salaryIncome.plus(hpPositive).plus(otherIncome).plus(cgNet).plus(capital.vda).minus(setOff)),
    'total less current-year loss',
    true,
  );
  b.amount(
    `${ti}/BroughtFwdLossesSetoff`,
    s(bfSetOff.plus(capital.bfSetOff)),
    'brought-forward loss set off',
    true,
  );
  b.amount(
    `${ti}/GrossTotalIncome`,
    s(salaryAfter.plus(hpAfterBf).plus(otherAfter).plus(cgAfterBf).plus(capital.vda)),
    'sum of the heads after set-off',
    true,
  );
  b.amount(`${ti}/DeductionsUnderScheduleVIA`, computation.deductionsAllowed, 'deductionsAllowed');
  b.amount(`${ti}/TotalIncome`, computation.totalIncome, 'totalIncome');
  b.amount(
    `${ti}/AggregateIncome`,
    computation.totalIncome,
    'totalIncome (no agricultural income)',
    true,
  );
  b.amount(
    `${ti}/LossesOfCurrentYearCarriedFwd`,
    s(currentCarry),
    "this year's loss carried forward (portal rule 486)",
    true,
  );

  // Part B - TTI.
  const tti = `${base}/PartB_TTI`;
  for (const key of [
    'TaxPayDeemedTotIncUs115JC',
    'Surcharge',
    'HealthEduCess',
    'TotalTaxPayablDeemedTotInc',
  ]) {
    b.set(`${tti}/${key}`, 0, 'MAPPED_DERIVED', 'no alternate minimum tax');
  }
  const comp = `${tti}/ComputationOfTaxLiability`;
  const normal = parseMoney(computation.normalRateTax).plus(parseMoney(computation.specialRateTax));
  b.amount(
    `${comp}/TaxPayableOnTI/TaxAtNormalRatesOnAggrInc`,
    computation.normalRateTax,
    'normalRateTax',
  );
  if (capital.mapped) {
    b.amount(
      `${comp}/TaxPayableOnTI/TaxAtSpecialRates`,
      s(capital.specialTax),
      'tax on capital gains at special rates',
      true,
    );
  } else {
    b.set(
      `${comp}/TaxPayableOnTI/TaxAtSpecialRates`,
      0,
      'MAPPED_DERIVED',
      'no special-rate income',
    );
  }
  b.set(`${comp}/TaxPayableOnTI/RebateOnAgriInc`, 0, 'MAPPED_DERIVED', 'no agricultural income');
  b.amount(
    `${comp}/TaxPayableOnTI/TaxPayableOnTotInc`,
    s(normal),
    'normalRateTax + specialRateTax',
    true,
  );
  b.amount(`${comp}/Rebate87A`, computation.rebate, 'rebate');
  const afterRebate = normal.minus(parseMoney(computation.rebate));
  const afterRebateAmount = afterRebate.isNegative() ? parseMoney('0') : afterRebate;
  b.amount(`${comp}/TaxPayableOnRebate`, s(afterRebateAmount), 'tax less rebate', true);
  for (const key of [
    'Surcharge25ofSI',
    'SurchargeOnAboveCrore',
    'Surcharge25ofSIBeforeMarginal',
    'SurchargeOnAboveCroreBeforeMarginal',
  ]) {
    b.set(
      `${comp}/${key}`,
      0,
      'MAPPED_DERIVED',
      'break-up of surcharge by band is not modelled (A-040)',
    );
  }
  b.amount(`${comp}/TotalSurcharge`, computation.surcharge, 'surcharge');
  b.amount(`${comp}/EducationCess`, computation.cess, 'cess');
  b.set(`${comp}/CreditUS115JD`, 0, 'MAPPED_DERIVED', 'no alternate minimum tax');
  b.set(
    `${comp}/TaxRelief/TotTaxRelief`,
    0,
    'MAPPED_DERIVED',
    'sections 89, 90 and 91 relief is not modelled',
  );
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
    if (isDate(dueDate) && isDate(filingDate) && filingDate <= dueDate) {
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
      'A credit has no ITR-2 head or the engine did not assert credits allowed',
    );
  } else {
    let sum = parseMoney('0');
    for (const field of Object.values(types)) {
      const amount = totals.get(field) ?? parseMoney('0');
      sum = sum.plus(amount);
      b.amount(`${paid}/${field}`, s(amount), `sum of ${field} credits claimed`, true);
    }
    if (s(sum) === computation.taxCreditsAllowed)
      b.amount(`${paid}/TotalTaxesPaid`, computation.taxCreditsAllowed, 'taxCreditsAllowed');
    else
      b.gap(
        `${paid}/TotalTaxesPaid`,
        'SOURCE_NOT_ASSERTED',
        'credits',
        'Claimed credits differ from allowed credits',
      );
  }

  // The schedules behind the totals (portal rule 493): TDS on salary from the salary entries, and
  // challans for advance and self-assessment tax. Anything else is a gap, never a guess.
  const salaryByName = new Map(
    salaryItems.map((item) => [(item.sourceName ?? '').trim().toLowerCase(), item]),
  );
  const tdsRows: Array<Record<string, unknown>> = [];
  let tdsOther = false;
  for (const credit of input.credits.filter((item) => item.creditType === 'TDS')) {
    const item = salaryByName.get((credit.deductorOrBank ?? '').trim().toLowerCase());
    const tan = text((item?.details as Record<string, unknown> | undefined)?.['employerTan']);
    if (!item || !tan) {
      tdsOther = true;
      continue;
    }
    tdsRows.push({
      EmployerOrDeductorOrCollectDetl: {
        TAN: tan,
        EmployerOrDeductorOrCollecterName: item.sourceName ?? '',
      },
      IncChrgSal: num(item.grossAmount),
      TotalTDSSal: num(credit.amountClaimed),
    });
  }
  if (tdsRows.length > 0) {
    b.set(
      `${base}/ScheduleTDS1/TDSonSalary`,
      tdsRows,
      'MAPPED_DERIVED',
      'TDS credits named after a salary employer with a TAN',
    );
    b.set(
      `${base}/ScheduleTDS1/TotalTDSonSalaries`,
      tdsRows.reduce((total, row) => total + (row['TotalTDSSal'] as number), 0),
      'MAPPED_DERIVED',
      'sum of the rows',
    );
  }
  if (tdsOther) {
    b.gap(
      `${base}/ScheduleTDS1`,
      'NO_SOURCE',
      'tax credits',
      'A TDS credit does not match a salary employer that has a TAN: put the employer name on the credit and the TAN on the salary entry. Other TDS needs Schedule TDS2, which is not built',
    );
  }
  const challans: Array<Record<string, unknown>> = [];
  let challanGap = false;
  for (const credit of input.credits.filter(
    (item) => item.creditType === 'ADVANCE_TAX' || item.creditType === 'SELF_ASSESSMENT_TAX',
  )) {
    const match = /^([0-9A-Z]{7})\/(\d{1,5})$/.exec(credit.reference ?? '');
    if (!match || !credit.paymentDate) {
      challanGap = true;
      continue;
    }
    challans.push({
      BSRCode: match[1],
      DateDep: credit.paymentDate,
      SrlNoOfChaln: Number(match[2]),
      Amt: num(credit.amountClaimed),
    });
  }
  if (challans.length > 0) {
    b.set(
      `${base}/ScheduleIT/TaxPayment`,
      challans,
      'MAPPED_DERIVED',
      'advance and self-assessment credits with a BSR/serial reference',
    );
    b.set(
      `${base}/ScheduleIT/TotalTaxPayments`,
      challans.reduce((total, row) => total + (row['Amt'] as number), 0),
      'MAPPED_DERIVED',
      'sum of the challans',
    );
  }
  if (challanGap) {
    b.gap(
      `${base}/ScheduleIT`,
      'NO_SOURCE',
      'tax credits',
      'Advance and self-assessment tax need a payment date and a reference written as BSRCODE/SERIAL, for example 0510308/00123',
    );
  }
  if (input.credits.some((item) => item.creditType === 'TCS')) {
    b.gap(
      `${base}/ScheduleTCS`,
      'NO_SOURCE',
      'tax credits',
      'TCS credits need the collector details of Schedule TCS, which is not built',
    );
  }

  // Tax chain from the rounded figures, so every identity holds (assumption A-021).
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
  const afterRebateN = numberAt(`${comp}/TaxPayableOnRebate`);
  const surchargeN = numberAt(`${comp}/TotalSurcharge`);
  const cessN = numberAt(`${comp}/EducationCess`);
  const interestParts = [
    'IntrstPayUs234A',
    'IntrstPayUs234B',
    'IntrstPayUs234C',
    'LateFilingFee234F',
  ].map((k) => numberAt(`${comp}/IntrstPay/${k}`));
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
      `${comp}/GrossTaxLiability`,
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

  // Verification.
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
    b.set(
      `${base}/Verification/Place`,
      who.address.cityOrTownOrDistrict,
      'MAPPED_DERIVED',
      'residence city (assumption A-020)',
    );
  } else {
    b.gap(`${base}/Verification`, 'NO_SOURCE', 'verification', 'Needs the taxpayer identity');
  }
  void finalStatutory;
  void num;
  return result(b, request, computation);
}

function result(
  b: DraftBuilder,
  request: ItrDraftInput,
  computation: TaxComputationOutput,
): ItrDraftResult {
  return {
    adapterVersion: ITR2_AY2026_27_ADAPTER_VERSION,
    formCode: 'ITR-2',
    assessmentYear: '2026-27',
    payload: b.payload,
    mapping: b.mapping,
    engineeringOnly: request.engineeringRelease || computation.computationMode === 'PREVIEW',
  };
}
